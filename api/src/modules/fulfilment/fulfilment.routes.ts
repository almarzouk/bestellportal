import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import type { Tx } from '../../db/client.js';
import {
  backorders,
  companies,
  invoiceItems,
  invoices,
  orderItems,
  orders,
  paymentTerms,
  productVariants,
  shipmentItems,
  shipments,
  stockLevels,
} from '../../db/schema/index.js';
import { audit } from '../../lib/audit.js';
import { addDays, berlinDate } from '../../lib/dates.js';
import { idParam, route } from '../../lib/http.js';
import { totals } from '../../lib/money.js';
import { nextNumber } from '../../lib/numbers.js';
import { offset, pageQuery, paged } from '../../lib/pagination.js';
import { conflict, notFound, unprocessable } from '../../lib/problem.js';
import { notify } from '../../services/notify.service.js';
import { emitEvent } from '../../services/webhook.service.js';
import { transition, type OrderRow } from '../orders/order.service.js';

export const fulfilmentRouter = Router();
const INSIDE = { kind: 'staff', roles: ['inside_sales', 'admin'] } as const;

/** Rechnung für die Positionen einer Lieferung erzeugen (fortlaufende Nummer, GoBD: unveränderlich). */
export async function createInvoiceForShipment(
  tx: Tx,
  order: OrderRow,
  shipmentId: string,
  lines: { orderItemId: string; quantity: number }[],
) {
  const items = await tx
    .select()
    .from(orderItems)
    .where(
      inArray(
        orderItems.id,
        lines.map((l) => l.orderItemId),
      ),
    );
  const invLines = lines.map((l) => {
    const it = items.find((i) => i.id === l.orderItemId)!;
    return {
      orderItemId: it.id,
      sku: it.sku,
      name: it.name,
      quantity: l.quantity,
      unitPriceCents: it.unitPriceCents,
      vatRate: it.vatRate,
      lineNetCents: it.unitPriceCents * l.quantity,
    };
  });
  const sum = totals(invLines);
  const [c] = await tx
    .select({ netDays: paymentTerms.netDays })
    .from(companies)
    .leftJoin(paymentTerms, eq(paymentTerms.id, companies.paymentTermId))
    .where(eq(companies.id, order.companyId));
  const issueDate = berlinDate();
  const invoiceNumber = await nextNumber(tx, 'RE');
  const [inv] = await tx
    .insert(invoices)
    .values({
      invoiceNumber,
      companyId: order.companyId,
      orderId: order.id,
      shipmentId,
      issueDate,
      dueDate: order.paymentMethod === 'prepayment' ? issueDate : addDays(issueDate, c?.netDays ?? 30),
      netCents: sum.netCents,
      vatCents: sum.vatCents,
      grossCents: sum.grossCents,
      status: order.paymentMethod === 'prepayment' ? 'paid' : 'open',
      paidAt: order.paymentMethod === 'prepayment' ? new Date() : null,
      billingAddress: order.billingAddress,
    })
    .returning();
  await tx.insert(invoiceItems).values(invLines.map((l) => ({ ...l, invoiceId: inv!.id })));
  await emitEvent(tx, 'invoice.created', {
    invoiceId: inv!.id,
    invoiceNumber,
    orderNumber: order.orderNumber,
  });
  return inv!;
}

route(fulfilmentRouter, '/orders', {
  method: 'post',
  path: '/:id/shipments',
  tag: 'fulfilment',
  summary: 'Lieferung (auch Teillieferung) erfassen – bucht Bestand ab, erzeugt Rechnung und Rückstände',
  access: INSIDE,
  params: idParam,
  status: 201,
  body: z.object({
    carrier: z.enum(['DHL', 'DPD', 'GLS', 'UPS', 'Spedition', 'Eigene Tour']),
    trackingNumber: z.string().trim().max(60).optional(),
    items: z
      .array(z.object({ orderItemId: z.string().uuid(), quantity: z.number().int().min(1) }))
      .min(1)
      .max(500),
  }),
  handler: async ({ db, user, params, body, req }) =>
    db.transaction(async (tx) => {
      const [o] = await tx.select().from(orders).where(eq(orders.id, params.id)).for('update');
      if (!o) throw notFound('Bestellung');
      if (!['confirmed', 'partially_shipped'].includes(o.status)) {
        throw conflict('Lieferungen sind erst nach Auftragsbestätigung möglich.', 'invalid-transition');
      }
      const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, o.id)).for('update');
      const ids = [...new Set(items.map((i) => i.variantId))].sort();
      const stock = await tx
        .select()
        .from(stockLevels)
        .where(inArray(stockLevels.variantId, ids))
        .orderBy(asc(stockLevels.variantId))
        .for('update');
      for (const l of body.items) {
        const it = items.find((i) => i.id === l.orderItemId);
        if (!it) throw unprocessable('Position gehört nicht zur Bestellung.', 'invalid-item');
        const open = it.quantity - it.shippedQuantity;
        if (l.quantity > open)
          throw unprocessable(it.sku + ': nur noch ' + open + ' offen.', 'over-shipment');
        const s = stock.find((x) => x.variantId === it.variantId);
        if (!s || s.onHand < l.quantity) {
          throw unprocessable(it.sku + ': nur ' + (s?.onHand ?? 0) + ' am Lager.', 'insufficient-stock');
        }
        s.onHand -= l.quantity;
      }
      const shipmentNumber = await nextNumber(tx, 'LS');
      const [sh] = await tx
        .insert(shipments)
        .values({
          shipmentNumber,
          orderId: o.id,
          carrier: body.carrier,
          trackingNumber: body.trackingNumber,
          status: 'shipped',
          shippedAt: new Date(),
          createdById: user.userId,
        })
        .returning();
      await tx.insert(shipmentItems).values(body.items.map((l) => ({ ...l, shipmentId: sh!.id })));
      for (const l of body.items) {
        const it = items.find((i) => i.id === l.orderItemId)!;
        it.shippedQuantity += l.quantity;
        await tx
          .update(orderItems)
          .set({ shippedQuantity: it.shippedQuantity })
          .where(eq(orderItems.id, it.id));
        await tx
          .update(stockLevels)
          .set({
            onHand: sql`${stockLevels.onHand} - ${l.quantity}`,
            reserved: sql`greatest(0, ${stockLevels.reserved} - ${l.quantity})`,
            updatedAt: new Date(),
          })
          .where(eq(stockLevels.variantId, it.variantId));
      }
      // Rückstände für offene Mengen pflegen
      for (const it of items) {
        const open = it.quantity - it.shippedQuantity;
        const [bo] = await tx
          .select()
          .from(backorders)
          .where(and(eq(backorders.orderItemId, it.id), eq(backorders.status, 'open')));
        if (open === 0 && bo)
          await tx.update(backorders).set({ status: 'fulfilled' }).where(eq(backorders.id, bo.id));
        else if (open > 0) {
          const s = stock.find((x) => x.variantId === it.variantId);
          if (bo) await tx.update(backorders).set({ quantity: open }).where(eq(backorders.id, bo.id));
          else {
            await tx.insert(backorders).values({
              orderItemId: it.id,
              quantity: open,
              expectedDate: s?.restockDate ?? addDays(berlinDate(), 7),
            });
          }
        }
      }
      const fully = items.every((i) => i.shippedQuantity >= i.quantity);
      await transition(
        tx,
        o,
        fully ? 'shipped' : 'partially_shipped',
        user.userId,
        'Lieferung ' + shipmentNumber + ' (' + body.carrier + ')',
      );
      const inv = await createInvoiceForShipment(tx, o, sh!.id, body.items);
      await audit(
        tx,
        user,
        'shipment.created',
        'order',
        o.id,
        { shipmentNumber, companyId: o.companyId },
        req,
      );
      await emitEvent(tx, 'order.shipped', {
        orderId: o.id,
        orderNumber: o.orderNumber,
        shipmentNumber,
        trackingNumber: body.trackingNumber ?? null,
        complete: fully,
      });
      await notify(tx, [o.placedById], {
        type: 'order.shipped',
        title: (fully ? 'Versandt: ' : 'Teillieferung: ') + o.orderNumber,
        body: body.carrier + (body.trackingNumber ? ' · Sendung ' + body.trackingNumber : ''),
        link: '/portal/bestellungen/' + o.id,
      });
      return { shipment: sh, invoice: { id: inv.id, invoiceNumber: inv.invoiceNumber } };
    }),
});

route(fulfilmentRouter, '/shipments', {
  method: 'post',
  path: '/:id/delivered',
  tag: 'fulfilment',
  summary: 'Zustellung bestätigen (schließt die Bestellung, wenn alles zugestellt ist)',
  access: INSIDE,
  params: idParam,
  handler: async ({ db, user, params }) =>
    db.transaction(async (tx) => {
      const [sh] = await tx.select().from(shipments).where(eq(shipments.id, params.id)).for('update');
      if (!sh) throw notFound('Lieferung');
      if (sh.status === 'delivered') return { ok: true };
      await tx
        .update(shipments)
        .set({ status: 'delivered', deliveredAt: new Date() })
        .where(eq(shipments.id, sh.id));
      const [o] = await tx.select().from(orders).where(eq(orders.id, sh.orderId)).for('update');
      const pending = await tx
        .select({ n: sql<number>`count(*)` })
        .from(shipments)
        .where(and(eq(shipments.orderId, sh.orderId), sql`${shipments.status} <> 'delivered'`));
      if (o && o.status === 'shipped' && Number(pending[0]?.n ?? 0) === 0) {
        await transition(tx, o, 'completed', user.userId, 'Vollständig zugestellt');
      }
      return { ok: true };
    }),
});

route(fulfilmentRouter, '/fulfilment', {
  method: 'get',
  path: '/queue',
  tag: 'fulfilment',
  summary: 'Auftragseingang: Bestellungen nach Bearbeitungsstatus gruppiert',
  access: INSIDE,
  handler: async ({ db }) => {
    const rows = await db
      .select({
        status: orders.status,
        n: sql<number>`count(*)`,
        net: sql<number>`coalesce(sum(${orders.netCents}),0)`,
      })
      .from(orders)
      .groupBy(orders.status);
    return rows.map((r) => ({ status: r.status, count: Number(r.n), netCents: Number(r.net) }));
  },
});

route(fulfilmentRouter, '/fulfilment', {
  method: 'get',
  path: '/backorders',
  tag: 'fulfilment',
  summary: 'Offene Rückstände mit erwartetem Liefertermin',
  access: INSIDE,
  query: pageQuery,
  handler: async ({ db, query }) => {
    const cond = eq(backorders.status, 'open');
    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)` })
      .from(backorders)
      .where(cond);
    const rows = await db
      .select({
        id: backorders.id,
        quantity: backorders.quantity,
        expectedDate: backorders.expectedDate,
        createdAt: backorders.createdAt,
        sku: orderItems.sku,
        name: orderItems.name,
        orderId: orders.id,
        orderNumber: orders.orderNumber,
        companyName: companies.name,
        onHand: stockLevels.onHand,
      })
      .from(backorders)
      .innerJoin(orderItems, eq(orderItems.id, backorders.orderItemId))
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .innerJoin(companies, eq(companies.id, orders.companyId))
      .innerJoin(productVariants, eq(productVariants.id, orderItems.variantId))
      .leftJoin(stockLevels, eq(stockLevels.variantId, orderItems.variantId))
      .where(cond)
      .orderBy(asc(backorders.expectedDate))
      .limit(query.pageSize)
      .offset(offset(query));
    return paged(rows, Number(total), query);
  },
});

route(fulfilmentRouter, '/fulfilment', {
  method: 'patch',
  path: '/backorders/:id',
  tag: 'fulfilment',
  summary: 'Erwarteten Liefertermin eines Rückstands ändern oder Rückstand stornieren',
  access: INSIDE,
  params: idParam,
  body: z.object({
    expectedDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    status: z.enum(['open', 'cancelled']).optional(),
  }),
  handler: async ({ db, params, body }) => {
    const [b] = await db.update(backorders).set(body).where(eq(backorders.id, params.id)).returning();
    if (!b) throw notFound('Rückstand');
    return b;
  },
});

route(fulfilmentRouter, '/shipments', {
  method: 'get',
  path: '/',
  tag: 'fulfilment',
  summary: 'Lieferungen',
  access: INSIDE,
  query: pageQuery,
  handler: async ({ db, query }) => {
    const [{ total } = { total: 0 }] = await db.select({ total: sql<number>`count(*)` }).from(shipments);
    const rows = await db
      .select({
        id: shipments.id,
        shipmentNumber: shipments.shipmentNumber,
        carrier: shipments.carrier,
        trackingNumber: shipments.trackingNumber,
        status: shipments.status,
        shippedAt: shipments.shippedAt,
        deliveredAt: shipments.deliveredAt,
        orderId: orders.id,
        orderNumber: orders.orderNumber,
        companyName: companies.name,
      })
      .from(shipments)
      .innerJoin(orders, eq(orders.id, shipments.orderId))
      .innerJoin(companies, eq(companies.id, orders.companyId))
      .orderBy(desc(shipments.createdAt))
      .limit(query.pageSize)
      .offset(offset(query));
    return paged(rows, Number(total), query);
  },
});
