import { eq } from 'drizzle-orm';
import { env } from '../../config/env.js';
import { db } from '../../db/client.js';
import { companies, orderItems, orders } from '../../db/schema/index.js';
import { logger } from '../../lib/logger.js';

/**
 * Überträgt eine eingereichte Bestellung an das (simulierte) ERP. Das ERP antwortet mit
 * seiner Auftragsnummer, die als erpReference gespeichert wird. Fehler werden protokolliert,
 * der Job wird von BullMQ mit Backoff wiederholt.
 */
export async function exportOrderToErp(orderId: string, fetchImpl: typeof fetch = fetch) {
  const [o] = await db
    .select({ o: orders, customerNumber: companies.customerNumber, companyName: companies.name })
    .from(orders)
    .innerJoin(companies, eq(companies.id, orders.companyId))
    .where(eq(orders.id, orderId));
  if (!o || o.o.exportedAt) return;
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  const payload = {
    orderNumber: o.o.orderNumber,
    customerNumber: o.customerNumber,
    customerName: o.companyName,
    customerReference: o.o.customerReference,
    requestedDeliveryDate: o.o.requestedDeliveryDate,
    shippingAddress: o.o.shippingAddress,
    lines: items.map((i) => ({
      position: i.position,
      sku: i.sku,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
    })),
    netCents: o.o.netCents,
  };
  const res = await fetchImpl(env.ERP_MOCK_URL + '/orders', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error('ERP antwortete mit HTTP ' + res.status);
  const body = (await res.json()) as { erpReference?: string };
  await db
    .update(orders)
    .set({ exportedAt: new Date(), erpReference: body.erpReference ?? null })
    .where(eq(orders.id, orderId));
  logger.info({ orderId, erpReference: body.erpReference }, 'Bestellung an ERP übertragen');
}
