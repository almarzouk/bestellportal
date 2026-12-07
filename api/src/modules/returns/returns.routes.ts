import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import type { DbOrTx } from '../../db/client.js';
import {
  companies,
  creditNotes,
  invoiceItems,
  invoices,
  orderItems,
  orders,
  returnItems,
  returnRequests,
  salesRepAssignments,
  stockLevels,
  users,
} from '../../db/schema/index.js';
import { audit } from '../../lib/audit.js';
import { hasRole, type Principal } from '../../lib/auth.js';
import { berlinDate } from '../../lib/dates.js';
import { idParam, route } from '../../lib/http.js';
import { totals } from '../../lib/money.js';
import { nextNumber } from '../../lib/numbers.js';
import { offset, pageQuery, paged } from '../../lib/pagination.js';
import { conflict, notFound, unprocessable } from '../../lib/problem.js';
import { assertCompanyAccess } from '../../services/access.service.js';
import { notify } from '../../services/notify.service.js';
import { emitEvent } from '../../services/webhook.service.js';
import { changeCredit, loadOrderFor, staffUserIds } from '../orders/order.service.js';

export const returnsRouter = Router();
const B = '/return-requests';
const REASONS = ['damaged', 'wrong_item', 'defective', 'not_needed', 'other'] as const;

/** bereits zurückgegebene (nicht abgelehnte) Mengen je Bestellposition */
async function returnedQuantities(db: DbOrTx, orderId: string) {
  const rows = await db
    .select({ orderItemId: returnItems.orderItemId, qty: sql<number>`sum(${returnItems.quantity})` })
    .from(returnItems)
    .innerJoin(returnRequests, eq(returnRequests.id, returnItems.returnRequestId))
    .where(and(eq(returnRequests.orderId, orderId), sql`${returnRequests.status} <> 'rejected'`))
    .groupBy(returnItems.orderItemId);
  return new Map(rows.map((r) => [r.orderItemId, Number(r.qty)]));
}

route(returnsRouter, B, {
  method: 'post',
  path: '/',
  tag: 'returns',
  summary: 'Reklamation/Retoure zu gelieferten Positionen anlegen',
  access: { kind: 'customer' },
  status: 201,
  body: z.object({
    orderId: z.string().uuid(),
    reason: z.enum(REASONS),
    description: z.string().trim().min(10).max(2000),
    photoUrls: z.array(z.string().url().max(500)).max(5).default([]),
    items: z
      .array(z.object({ orderItemId: z.string().uuid(), quantity: z.number().int().min(1) }))
      .min(1)
      .max(100),
  }),
  handler: async ({ db, user, body, req }) =>
    db.transaction(async (tx) => {
      const o = await loadOrderFor(tx, user, body.orderId, true);
      if (!['partially_shipped', 'shipped', 'completed'].includes(o.status)) {
        throw unprocessable('Retouren sind erst nach Lieferung möglich.', 'not-delivered');
      }
      const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, o.id));
      const already = await returnedQuantities(tx, o.id);
      for (const l of body.items) {
        const it = items.find((i) => i.id === l.orderItemId);
        if (!it) throw unprocessable('Position gehört nicht zur Bestellung.', 'invalid-item');
        const max = it.shippedQuantity - (already.get(it.id) ?? 0);
        if (l.quantity > max) {
          throw unprocessable(it.sku + ': höchstens ' + max + ' retournierbar.', 'over-return');
        }
      }
      const returnNumber = await nextNumber(tx, 'RT');
      const [rr] = await tx
        .insert(returnRequests)
        .values({
          returnNumber,
          companyId: o.companyId,
          orderId: o.id,
          requestedById: user.userId,
          reason: body.reason,
          description: body.description,
          photoUrls: body.photoUrls,
        })
        .returning();
      await tx.insert(returnItems).values(body.items.map((l) => ({ ...l, returnRequestId: rr!.id })));
      await audit(
        tx,
        user,
        'return.requested',
        'return_request',
        rr!.id,
        { returnNumber, orderId: o.id },
        req,
      );
      await notify(tx, await staffUserIds(tx), {
        type: 'return.requested',
        title: 'Neue Reklamation ' + returnNumber,
        body: o.orderNumber,
        link: '/intern/retouren/' + rr!.id,
      });
      return rr;
    }),
});

function scope(user: Principal, db: DbOrTx): SQL | undefined {
  if (user.kind === 'customer') return eq(returnRequests.companyId, user.companyId!);
  if (hasRole(user, 'admin', 'inside_sales')) return undefined;
  return inArray(
    returnRequests.companyId,
    db
      .select({ id: salesRepAssignments.companyId })
      .from(salesRepAssignments)
      .where(eq(salesRepAssignments.userId, user.userId)),
  );
}

route(returnsRouter, B, {
  method: 'get',
  path: '/',
  tag: 'returns',
  summary: 'Reklamationen',
  access: { kind: 'user' },
  query: pageQuery.extend({ status: z.enum(['requested', 'approved', 'rejected', 'credited']).optional() }),
  handler: async ({ db, user, query }) => {
    const cond = and(scope(user, db), query.status ? eq(returnRequests.status, query.status) : undefined);
    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)` })
      .from(returnRequests)
      .where(cond);
    const rows = await db
      .select({
        id: returnRequests.id,
        returnNumber: returnRequests.returnNumber,
        status: returnRequests.status,
        reason: returnRequests.reason,
        createdAt: returnRequests.createdAt,
        orderId: orders.id,
        orderNumber: orders.orderNumber,
        companyName: companies.name,
        requestedBy: sql<string>`${users.firstName} || ' ' || ${users.lastName}`,
      })
      .from(returnRequests)
      .innerJoin(orders, eq(orders.id, returnRequests.orderId))
      .innerJoin(companies, eq(companies.id, returnRequests.companyId))
      .innerJoin(users, eq(users.id, returnRequests.requestedById))
      .where(cond)
      .orderBy(desc(returnRequests.createdAt))
      .limit(query.pageSize)
      .offset(offset(query));
    return paged(rows, Number(total), query);
  },
});

route(returnsRouter, B, {
  method: 'get',
  path: '/:id',
  tag: 'returns',
  summary: 'Reklamationsdetail',
  access: { kind: 'user' },
  params: idParam,
  handler: async ({ db, user, params }) => {
    const [rr] = await db.select().from(returnRequests).where(eq(returnRequests.id, params.id));
    if (!rr || (user.kind === 'customer' && rr.companyId !== user.companyId)) throw notFound('Reklamation');
    if (user.kind === 'staff') await assertCompanyAccess(db, user, rr.companyId);
    const items = await db
      .select({
        id: returnItems.id,
        orderItemId: returnItems.orderItemId,
        quantity: returnItems.quantity,
        sku: orderItems.sku,
        name: orderItems.name,
        unitPriceCents: orderItems.unitPriceCents,
        vatRate: orderItems.vatRate,
      })
      .from(returnItems)
      .innerJoin(orderItems, eq(orderItems.id, returnItems.orderItemId))
      .where(eq(returnItems.returnRequestId, rr.id));
    const [o] = await db
      .select({ orderNumber: orders.orderNumber, companyName: companies.name })
      .from(orders)
      .innerJoin(companies, eq(companies.id, orders.companyId))
      .where(eq(orders.id, rr.orderId));
    const [cn] = await db.select().from(creditNotes).where(eq(creditNotes.returnRequestId, rr.id));
    const value = totals(
      items.map((i) => ({ lineNetCents: i.unitPriceCents * i.quantity, vatRate: i.vatRate })),
    );
    return { ...rr, order: o, items, creditNote: cn ?? null, value };
  },
});

route(returnsRouter, B, {
  method: 'post',
  path: '/:id/decide',
  tag: 'returns',
  summary: 'Reklamation entscheiden – bei Annahme Gutschrift, Wiedereinlagerung und Kreditentlastung',
  access: { kind: 'staff', roles: ['inside_sales', 'admin'] },
  params: idParam,
  body: z.object({
    decision: z.enum(['approve', 'reject']),
    note: z.string().trim().min(3).max(1000),
    restock: z.boolean().default(true),
  }),
  handler: async ({ db, user, params, body, req }) =>
    db.transaction(async (tx) => {
      const [rr] = await tx
        .select()
        .from(returnRequests)
        .where(eq(returnRequests.id, params.id))
        .for('update');
      if (!rr) throw notFound('Reklamation');
      if (rr.status !== 'requested') throw conflict('Bereits entschieden.', 'already-decided');
      if (body.decision === 'reject') {
        await tx
          .update(returnRequests)
          .set({
            status: 'rejected',
            decidedById: user.userId,
            decisionNote: body.note,
            decidedAt: new Date(),
          })
          .where(eq(returnRequests.id, rr.id));
        await notify(tx, [rr.requestedById], {
          type: 'return.rejected',
          title: 'Reklamation ' + rr.returnNumber + ' abgelehnt',
          body: body.note,
          link: '/portal/retouren/' + rr.id,
        });
        await audit(tx, user, 'return.rejected', 'return_request', rr.id, { companyId: rr.companyId }, req);
        return { ok: true, status: 'rejected' };
      }
      const items = await tx
        .select({ ri: returnItems, oi: orderItems })
        .from(returnItems)
        .innerJoin(orderItems, eq(orderItems.id, returnItems.orderItemId))
        .where(eq(returnItems.returnRequestId, rr.id));
      const lines = items.map((i) => ({
        lineNetCents: i.oi.unitPriceCents * i.ri.quantity,
        vatRate: i.oi.vatRate,
      }));
      const sum = totals(lines);
      // Rechnung, über die die Positionen abgerechnet wurden
      const [inv] = await tx
        .select({ id: invoices.id })
        .from(invoices)
        .innerJoin(invoiceItems, eq(invoiceItems.invoiceId, invoices.id))
        .where(
          inArray(
            invoiceItems.orderItemId,
            items.map((i) => i.oi.id),
          ),
        )
        .limit(1);
      const creditNoteNumber = await nextNumber(tx, 'GS');
      const [cn] = await tx
        .insert(creditNotes)
        .values({
          creditNoteNumber,
          companyId: rr.companyId,
          returnRequestId: rr.id,
          invoiceId: inv?.id ?? null,
          netCents: sum.netCents,
          vatCents: sum.vatCents,
          grossCents: sum.grossCents,
          issueDate: berlinDate(),
        })
        .returning();
      if (body.restock && rr.reason !== 'damaged' && rr.reason !== 'defective') {
        for (const i of items) {
          await tx
            .update(stockLevels)
            .set({ onHand: sql`${stockLevels.onHand} + ${i.ri.quantity}`, updatedAt: new Date() })
            .where(eq(stockLevels.variantId, i.oi.variantId));
        }
      }
      await changeCredit(tx, rr.companyId, -sum.grossCents, 'credit_note', creditNoteNumber);
      await tx
        .update(returnRequests)
        .set({ status: 'credited', decidedById: user.userId, decisionNote: body.note, decidedAt: new Date() })
        .where(eq(returnRequests.id, rr.id));
      await emitEvent(tx, 'return.approved', {
        returnNumber: rr.returnNumber,
        creditNoteNumber,
        grossCents: sum.grossCents,
      });
      await notify(tx, [rr.requestedById], {
        type: 'return.approved',
        title: 'Reklamation ' + rr.returnNumber + ' angenommen',
        body: 'Gutschrift ' + creditNoteNumber + ' wurde erstellt.',
        link: '/portal/retouren/' + rr.id,
      });
      await audit(
        tx,
        user,
        'return.approved',
        'return_request',
        rr.id,
        { creditNoteNumber, companyId: rr.companyId },
        req,
      );
      return { ok: true, status: 'credited', creditNote: cn };
    }),
});
