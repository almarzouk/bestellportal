import { and, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import { Router, type Request } from 'express';
import type { Db, DbOrTx } from '../../db/client.js';
import { z } from 'zod';
import {
  approvalRequests,
  approvalRules,
  cartItems,
  carts,
  companies,
  companyUsers,
  invoices,
  orderItems,
  orders,
  salesRepAssignments,
  shipmentItems,
  shipments,
  users,
} from '../../db/schema/index.js';
import { CANCELLABLE_BY_CUSTOMER, ORDER_STATUSES } from '../../domain/order-state.js';
import { audit } from '../../lib/audit.js';
import { hasRole, type Principal } from '../../lib/auth.js';
import { idParam, route } from '../../lib/http.js';
import { formatEur } from '../../lib/money.js';
import { offset, pageQuery, paged } from '../../lib/pagination.js';
import { conflict, forbidden, notFound, unprocessable } from '../../lib/problem.js';
import { assertCompanyAccess } from '../../services/access.service.js';
import { notify } from '../../services/notify.service.js';
import { emitEvent } from '../../services/webhook.service.js';
import { enqueue } from '../../jobs/queue.js';
import { addToCart, cartView, getOrCreateCart } from '../cart/cart.service.js';
import {
  changeCredit,
  loadOrderFor,
  orderDetail,
  placeOrder,
  releaseOrder,
  staffUserIds,
  submitOrApplyCredit,
  transition,
  type OrderRow,
} from './order.service.js';
import { outerId } from '../../db/sql.js';

export const ordersRouter = Router();
const B = '/orders';

const checkoutBody = z.object({
  shippingAddressId: z.string().uuid(),
  billingAddressId: z.string().uuid(),
  costCenterId: z.string().uuid().nullable().optional(),
  customerReference: z.string().trim().max(60).nullable().optional(),
  requestedDeliveryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  note: z.string().trim().max(1000).nullable().optional(),
  paymentMethod: z.enum(['invoice', 'prepayment']).default('invoice'),
  acceptAgb: z.literal(true, { error: 'Bitte die AGB akzeptieren.' }),
});

route(ordersRouter, B, {
  method: 'post',
  path: '/',
  tag: 'orders',
  summary: 'Bestellung aus dem Warenkorb absenden (Idempotency-Key erforderlich)',
  access: { kind: 'user' },
  idempotent: true,
  status: 201,
  body: checkoutBody,
  handler: async ({ db, user, body, req }) => {
    if (
      !user.roles.some((r) =>
        ['buyer', 'approver', 'customer_admin', 'inside_sales', 'field_sales'].includes(r),
      )
    ) {
      throw forbidden('Diese Rolle kann nicht bestellen.');
    }
    if (body.requestedDeliveryDate && body.requestedDeliveryDate < new Date().toISOString().slice(0, 10)) {
      throw unprocessable('Wunschtermin liegt in der Vergangenheit.', 'invalid-delivery-date');
    }
    return db.transaction(async (tx) => {
      const cart = await getOrCreateCart(tx, user);
      // Warenkorbzeile sperren: verhindert doppelte Bestellung aus zwei Tabs
      await tx.select().from(carts).where(eq(carts.id, cart.id)).for('update');
      const items = await tx.select().from(cartItems).where(eq(cartItems.cartId, cart.id));
      let placedById = user.userId;

      let repId: string | null = null;
      if (user.kind === 'staff') {
        if (!cart.onBehalfOfUserId) throw unprocessable('Kein Ansprechpartner gewählt.', 'no-cart-context');
        await assertCompanyAccess(tx, user, cart.companyId);
        placedById = cart.onBehalfOfUserId;
        repId = user.userId;
      }
      const [cu] = await tx.select().from(companyUsers).where(eq(companyUsers.userId, placedById));
      const placedByRole: 'buyer' | 'approver' | 'admin' = cu?.role ?? 'buyer';
      const order = await placeOrder(
        tx,
        {
          companyId: cart.companyId,
          placedById,
          placedByRepId: repId,
          placedByRole,
          lines: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
          shippingAddressId: body.shippingAddressId,
          billingAddressId: body.billingAddressId,
          costCenterId: body.costCenterId,
          customerReference: body.customerReference,
          requestedDeliveryDate: body.requestedDeliveryDate,
          note: body.note,
          paymentMethod: body.paymentMethod,
        },
        user,
        req,
      );
      await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
      return {
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        netCents: order.netCents,
        grossCents: order.grossCents,
        approvalReasons: order.approvalReasons,
      };
    });
  },
});

const listQuery = pageQuery.extend({
  status: z.string().max(200).optional(),
  companyId: z.string().uuid().optional(),
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  mine: z.coerce.boolean().optional(),
});

route(ordersRouter, B, {
  method: 'get',
  path: '/',
  tag: 'orders',
  summary: 'Bestellungen (Kunde: eigene Firma; Außendienst: zugeordnete Kunden; Innendienst: alle)',
  access: { kind: 'user' },
  query: listQuery,
  handler: async ({ db, user, query }) => {
    const where: SQL[] = [];
    if (user.kind === 'customer') where.push(eq(orders.companyId, user.companyId!));
    else if (!hasRole(user, 'admin', 'inside_sales')) {
      where.push(
        inArray(
          orders.companyId,
          db
            .select({ id: salesRepAssignments.companyId })
            .from(salesRepAssignments)
            .where(eq(salesRepAssignments.userId, user.userId)),
        ),
      );
    }
    if (query.companyId && user.kind === 'staff') where.push(eq(orders.companyId, query.companyId));
    if (query.mine) where.push(eq(orders.placedById, user.userId));
    if (query.status) {
      const st = query.status.split(',').filter((s) => (ORDER_STATUSES as readonly string[]).includes(s));
      if (st.length) where.push(inArray(orders.status, st as (typeof ORDER_STATUSES)[number][]));
    }
    if (query.from) where.push(gte(orders.createdAt, new Date(query.from + 'T00:00:00Z')));
    if (query.to) where.push(lte(orders.createdAt, new Date(query.to + 'T23:59:59Z')));
    if (query.q) {
      where.push(
        or(
          ilike(orders.orderNumber, '%' + query.q + '%'),
          ilike(orders.customerReference, '%' + query.q + '%'),
          ilike(companies.name, '%' + query.q + '%'),
        )!,
      );
    }
    const cond = where.length ? and(...where) : undefined;
    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)` })
      .from(orders)
      .innerJoin(companies, eq(companies.id, orders.companyId))
      .where(cond);
    const sortMap = {
      createdAt: orders.createdAt,
      netCents: orders.netCents,
      orderNumber: orders.orderNumber,
    } as const;
    const sortKey = (query.sort?.replace('-', '') ?? 'createdAt') as keyof typeof sortMap;
    const col = sortMap[sortKey] ?? orders.createdAt;
    const rows = await db
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        status: orders.status,
        createdAt: orders.createdAt,
        netCents: orders.netCents,
        grossCents: orders.grossCents,
        customerReference: orders.customerReference,
        requestedDeliveryDate: orders.requestedDeliveryDate,
        paymentMethod: orders.paymentMethod,
        companyId: orders.companyId,
        companyName: companies.name,
        placedBy: sql<string>`${users.firstName} || ' ' || ${users.lastName}`,
        byRep: sql<boolean>`${orders.placedByRepId} is not null`,
        itemCount: sql<number>`(select count(*) from order_items i where i.order_id = ${outerId(orders)})`,
      })
      .from(orders)
      .innerJoin(companies, eq(companies.id, orders.companyId))
      .innerJoin(users, eq(users.id, orders.placedById))
      .where(cond)
      .orderBy(query.sort && !query.sort.startsWith('-') ? col : desc(col))
      .limit(query.pageSize)
      .offset(offset(query));
    return paged(rows, Number(total), query);
  },
});

route(ordersRouter, B, {
  method: 'get',
  path: '/:id',
  tag: 'orders',
  summary: 'Bestelldetail mit Positionen, Verlauf, Lieferungen und Rechnungen',
  access: { kind: 'user' },
  params: idParam,
  handler: async ({ db, user, params }) => {
    const o = await loadOrderFor(db, user, params.id);
    if (user.kind === 'staff') await assertCompanyAccess(db, user, o.companyId);
    const detail = await orderDetail(db, o);
    const ships = await db
      .select()
      .from(shipments)
      .where(eq(shipments.orderId, o.id))
      .orderBy(shipments.createdAt);
    const shipLines = ships.length
      ? await db
          .select()
          .from(shipmentItems)
          .where(
            inArray(
              shipmentItems.shipmentId,
              ships.map((s) => s.id),
            ),
          )
      : [];
    const invs = await db
      .select()
      .from(invoices)
      .where(eq(invoices.orderId, o.id))
      .orderBy(invoices.createdAt);
    return {
      ...detail,
      shipments: ships.map((s) => ({ ...s, items: shipLines.filter((l) => l.shipmentId === s.id) })),
      invoices: invs,
      canCancel:
        user.kind === 'customer'
          ? (CANCELLABLE_BY_CUSTOMER as readonly string[]).includes(o.status)
          : ['pending_approval', 'credit_hold', 'awaiting_prepayment', 'submitted', 'confirmed'].includes(
              o.status,
            ),
    };
  },
});

route(ordersRouter, B, {
  method: 'post',
  path: '/:id/cancel',
  tag: 'orders',
  summary: 'Bestellung stornieren (gibt Reservierung und Kreditrahmen frei)',
  access: { kind: 'user' },
  params: idParam,
  body: z.object({ reason: z.string().trim().min(3).max(300) }),
  handler: async ({ db, user, params, body, req }) =>
    db.transaction(async (tx) => {
      const o = await loadOrderFor(tx, user, params.id, true);
      if (user.kind === 'customer') {
        if (!(CANCELLABLE_BY_CUSTOMER as readonly string[]).includes(o.status)) {
          throw conflict(
            'Diese Bestellung wird bereits bearbeitet. Bitte wenden Sie sich an den Innendienst.',
            'not-cancellable',
          );
        }
        if (user.roles.includes('buyer') && o.placedById !== user.userId) {
          throw forbidden('Nur eigene Bestellungen können storniert werden.');
        }
      } else {
        await assertCompanyAccess(tx, user, o.companyId);
        if (!hasRole(user, 'inside_sales', 'admin')) throw forbidden();
      }
      await releaseOrder(tx, o);
      await transition(tx, o, 'cancelled', user.userId, body.reason);
      if (o.status === 'pending_approval') {
        await tx
          .update(approvalRequests)
          .set({ status: 'rejected', comment: 'Storniert', decidedAt: new Date() })
          .where(eq(approvalRequests.orderId, o.id));
      }
      await audit(
        tx,
        user,
        'order.cancelled',
        'order',
        o.id,
        { reason: body.reason, companyId: o.companyId },
        req,
      );
      await emitEvent(tx, 'order.cancelled', {
        orderId: o.id,
        orderNumber: o.orderNumber,
        reason: body.reason,
      });
      await notify(
        tx,
        [o.placedById].filter((id) => id !== user.userId),
        {
          type: 'order.cancelled',
          title: 'Bestellung ' + o.orderNumber + ' storniert',
          body: body.reason,
          link: '/portal/bestellungen/' + o.id,
        },
      );
      return { ok: true };
    }),
});

route(ordersRouter, B, {
  method: 'post',
  path: '/:id/reorder',
  tag: 'orders',
  summary: 'Erneut bestellen: Positionen in den Warenkorb (zu aktuellen Preisen)',
  access: { kind: 'customer' },
  params: idParam,
  handler: async ({ db, user, params }) => {
    const o = await loadOrderFor(db, user, params.id);
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, o.id));
    const cart = await getOrCreateCart(db, user);
    const results = [];
    for (const i of items) results.push(await addToCart(db, cart.id, i.variantId, i.quantity));
    return { results, cart: await cartView(db, cart.id) };
  },
});

route(ordersRouter, B, {
  method: 'post',
  path: '/:id/switch-to-prepayment',
  tag: 'orders',
  summary: 'Kunde: bei überschrittenem Kreditrahmen auf Vorkasse umstellen',
  access: { kind: 'customer' },
  params: idParam,
  handler: async ({ db, user, params, req }) =>
    db.transaction(async (tx) => {
      const o = await loadOrderFor(tx, user, params.id, true);
      if (o.status !== 'credit_hold') throw conflict('Nur bei Kreditprüfung möglich.', 'invalid-transition');
      await tx.update(orders).set({ paymentMethod: 'prepayment' }).where(eq(orders.id, o.id));
      await transition(tx, o, 'awaiting_prepayment', user.userId, 'Kunde hat Vorkasse gewählt');
      await audit(tx, user, 'order.prepayment_chosen', 'order', o.id, {}, req);
      return { ok: true, status: 'awaiting_prepayment' };
    }),
});

// ---------------------------------------------------------------- Innendienst-Aktionen

const INSIDE = { kind: 'staff', roles: ['inside_sales', 'admin'] } as const;

async function staffLoad(tx: DbOrTx, id: string) {
  const [o] = await tx.select().from(orders).where(eq(orders.id, id)).for('update');
  if (!o) throw notFound('Bestellung');
  return o;
}

route(ordersRouter, B, {
  method: 'post',
  path: '/:id/confirm',
  tag: 'fulfilment',
  summary: 'Auftrag bestätigen',
  access: INSIDE,
  params: idParam,
  body: z.object({ comment: z.string().max(300).optional(), erpReference: z.string().max(60).optional() }),
  handler: async ({ db, user, params, body, req }) =>
    db.transaction(async (tx) => {
      const o = await staffLoad(tx, params.id);
      await transition(tx, o, 'confirmed', user.userId, body.comment ?? 'Auftrag bestätigt');
      if (body.erpReference)
        await tx.update(orders).set({ erpReference: body.erpReference }).where(eq(orders.id, o.id));
      await audit(tx, user, 'order.confirmed', 'order', o.id, { companyId: o.companyId }, req);
      await emitEvent(tx, 'order.confirmed', { orderId: o.id, orderNumber: o.orderNumber });
      await notify(tx, [o.placedById], {
        type: 'order.confirmed',
        title: 'Auftragsbestätigung ' + o.orderNumber,
        body: 'Ihre Bestellung wurde bestätigt.',
        link: '/portal/bestellungen/' + o.id,
      });
      return { ok: true };
    }),
});

route(ordersRouter, B, {
  method: 'post',
  path: '/:id/release-credit',
  tag: 'fulfilment',
  summary: 'Kreditsperre manuell freigeben (Überziehung genehmigen)',
  access: INSIDE,
  params: idParam,
  body: z.object({ comment: z.string().trim().min(3).max(300) }),
  handler: async ({ db, user, params, body, req }) =>
    db.transaction(async (tx) => {
      const o = await staffLoad(tx, params.id);
      if (o.status !== 'credit_hold')
        throw conflict('Bestellung ist nicht in der Kreditprüfung.', 'invalid-transition');
      await changeCredit(tx, o.companyId, o.grossCents, 'order', o.orderNumber);
      await transition(tx, o, 'submitted', user.userId, 'Kredit freigegeben: ' + body.comment);
      await audit(
        tx,
        user,
        'order.credit_released',
        'order',
        o.id,
        { comment: body.comment, companyId: o.companyId },
        req,
      );
      await enqueue('erp-export', { orderId: o.id });
      return { ok: true };
    }),
});

route(ordersRouter, B, {
  method: 'post',
  path: '/:id/prepayment-received',
  tag: 'fulfilment',
  summary: 'Zahlungseingang der Vorkasse buchen',
  access: INSIDE,
  params: idParam,
  body: z.object({ reference: z.string().trim().min(2).max(80) }),
  handler: async ({ db, user, params, body, req }) =>
    db.transaction(async (tx) => {
      const o = await staffLoad(tx, params.id);
      if (o.status !== 'awaiting_prepayment') throw conflict('Keine Vorkasse offen.', 'invalid-transition');
      await transition(tx, o, 'submitted', user.userId, 'Vorkasse eingegangen (' + body.reference + ')');
      await audit(
        tx,
        user,
        'order.prepayment_received',
        'order',
        o.id,
        { reference: body.reference, companyId: o.companyId },
        req,
      );
      await enqueue('erp-export', { orderId: o.id });
      return { ok: true };
    }),
});

// ---------------------------------------------------------------- Freigaben (Kunde)

export const approvalsRouter = Router();
const A = '/approval-requests';
const APPROVERS = { kind: 'customer', roles: ['approver', 'customer_admin'] } as const;

route(approvalsRouter, A, {
  method: 'get',
  path: '/',
  tag: 'approvals',
  summary: 'Freigabeanfragen des Unternehmens',
  access: { kind: 'customer' },
  query: z.object({
    status: z.enum(['pending', 'approved', 'rejected']).optional(),
    mine: z.coerce.boolean().optional(),
  }),
  handler: async ({ db, user, query }) =>
    db
      .select({
        id: approvalRequests.id,
        status: approvalRequests.status,
        reasons: approvalRequests.reasons,
        createdAt: approvalRequests.createdAt,
        decidedAt: approvalRequests.decidedAt,
        comment: approvalRequests.comment,
        orderId: orders.id,
        orderNumber: orders.orderNumber,
        netCents: orders.netCents,
        customerReference: orders.customerReference,
        requestedBy: sql<string>`${users.firstName} || ' ' || ${users.lastName}`,
        requestedById: approvalRequests.requestedById,
        ruleName: approvalRules.name,
      })
      .from(approvalRequests)
      .innerJoin(orders, eq(orders.id, approvalRequests.orderId))
      .innerJoin(users, eq(users.id, approvalRequests.requestedById))
      .leftJoin(approvalRules, eq(approvalRules.id, approvalRequests.ruleId))
      .where(
        and(
          eq(approvalRequests.companyId, user.companyId!),
          query.status ? eq(approvalRequests.status, query.status) : undefined,
          query.mine || user.roles.includes('buyer')
            ? eq(approvalRequests.requestedById, user.userId)
            : undefined,
        ),
      )
      .orderBy(desc(approvalRequests.createdAt))
      .limit(200),
});

async function decide(
  db: Db,
  user: Principal,
  id: string,
  approve: boolean,
  comment: string | undefined,
  req: Request,
) {
  return db.transaction(async (tx) => {
    const [ar] = await tx
      .select()
      .from(approvalRequests)
      .where(and(eq(approvalRequests.id, id), eq(approvalRequests.companyId, user.companyId!)))
      .for('update');
    if (!ar) throw notFound('Freigabeanfrage');
    if (ar.requestedById === user.userId) {
      throw forbidden('Eigene Bestellungen können nicht selbst freigegeben werden.', 'self-approval');
    }
    if (ar.status !== 'pending')
      throw conflict('Über diese Anfrage wurde bereits entschieden.', 'already-decided');
    if (ar.ruleId && !user.roles.includes('customer_admin')) {
      const [rule] = await tx.select().from(approvalRules).where(eq(approvalRules.id, ar.ruleId));
      if (rule?.approverUserId && rule.approverUserId !== user.userId) {
        throw forbidden('Diese Freigabe ist einer anderen Person zugewiesen.', 'not-designated-approver');
      }
    }
    const [o] = await tx.select().from(orders).where(eq(orders.id, ar.orderId)).for('update');
    if (!o) throw notFound('Bestellung');
    await tx
      .update(approvalRequests)
      .set({
        status: approve ? 'approved' : 'rejected',
        decidedById: user.userId,
        decidedAt: new Date(),
        comment,
      })
      .where(eq(approvalRequests.id, ar.id));
    let status: string;
    if (approve) {
      status =
        (await submitOrApplyCredit(
          tx,
          o as OrderRow,
          user.userId,
          'Freigegeben' + (comment ? ': ' + comment : ''),
        )) ?? 'submitted';
      await emitEvent(tx, 'order.approved', { orderId: o.id, orderNumber: o.orderNumber });
      if (status === 'submitted') await enqueue('erp-export', { orderId: o.id });
      if (status !== 'awaiting_prepayment') {
        await notify(tx, await staffUserIds(tx), {
          type: status === 'submitted' ? 'order.submitted' : 'order.credit_hold',
          title: (status === 'submitted' ? 'Neue Bestellung ' : 'Kreditprüfung: ') + o.orderNumber,
          body: formatEur(o.netCents) + ' netto',
          link: '/intern/bestellungen/' + o.id,
        });
      }
    } else {
      await releaseOrder(tx, o as OrderRow);
      await transition(tx, o as OrderRow, 'rejected', user.userId, comment ?? 'Abgelehnt');
      status = 'rejected';
    }
    await notify(tx, [ar.requestedById], {
      type: approve ? 'approval.approved' : 'approval.rejected',
      title: 'Bestellung ' + o.orderNumber + (approve ? ' freigegeben' : ' abgelehnt'),
      body: comment ?? '',
      link: '/portal/bestellungen/' + o.id,
    });
    await audit(
      tx,
      user,
      approve ? 'approval.approved' : 'approval.rejected',
      'order',
      o.id,
      { comment },
      req,
    );
    return { ok: true, status };
  });
}

route(approvalsRouter, A, {
  method: 'post',
  path: '/:id/approve',
  tag: 'approvals',
  summary: 'Bestellung freigeben (nicht für eigene Bestellungen)',
  access: APPROVERS,
  params: idParam,
  body: z.object({ comment: z.string().trim().max(300).optional() }),
  handler: async ({ db, user, params, body, req }) => decide(db, user, params.id, true, body.comment, req),
});

route(approvalsRouter, A, {
  method: 'post',
  path: '/:id/reject',
  tag: 'approvals',
  summary: 'Bestellung ablehnen',
  access: APPROVERS,
  params: idParam,
  body: z.object({ comment: z.string().trim().min(3).max(300) }),
  handler: async ({ db, user, params, body, req }) => decide(db, user, params.id, false, body.comment, req),
});
