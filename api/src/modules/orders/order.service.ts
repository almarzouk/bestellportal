import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Request } from 'express';
import type { DbOrTx, Tx } from '../../db/client.js';
import {
  addresses,
  approvalRequests,
  approvalRules,
  companies,
  companyUsers,
  costCenters,
  creditAccounts,
  creditTransactions,
  orderItems,
  orderStatusHistory,
  orders,
  productVariants,
  products,
  packagingUnits,
  staffRoles,
  stockLevels,
  users,
} from '../../db/schema/index.js';
import { checkApproval, fitsCredit } from '../../domain/approval.js';
import { assertTransition, InvalidTransitionError, type OrderStatus } from '../../domain/order-state.js';
import { applyPackaging } from '../../domain/packaging.js';
import { audit } from '../../lib/audit.js';
import type { Principal } from '../../lib/auth.js';
import { totals } from '../../lib/money.js';
import { nextNumber } from '../../lib/numbers.js';
import { conflict, notFound, unprocessable } from '../../lib/problem.js';
import { budgetFor } from '../../services/budget.service.js';
import { notify } from '../../services/notify.service.js';
import { priceVariants } from '../../services/pricing.service.js';
import { emitEvent } from '../../services/webhook.service.js';
import { enqueue } from '../../jobs/queue.js';
import { formatEur } from '../../lib/money.js';

export type OrderRow = typeof orders.$inferSelect;

export interface PlaceOrderInput {
  companyId: string;
  /** Kunde, in dessen Namen bestellt wird */
  placedById: string;
  placedByRepId?: string | null;
  /** Rolle der bestellenden Person beim Kunden (für Freigabeprüfung) */
  placedByRole: 'buyer' | 'approver' | 'admin';
  lines: { variantId: string; quantity: number; fixedUnitPriceCents?: number }[];
  shippingAddressId: string;
  billingAddressId: string;
  costCenterId?: string | null;
  customerReference?: string | null;
  requestedDeliveryDate?: string | null;
  note?: string | null;
  paymentMethod: 'invoice' | 'prepayment';
  quoteId?: string | null;
}

const snapshot = (a: typeof addresses.$inferSelect) => ({
  label: a.label,
  recipient: a.recipient,
  street: a.street,
  postalCode: a.postalCode,
  city: a.city,
  country: a.country,
});

export async function transition(
  tx: DbOrTx,
  order: Pick<OrderRow, 'id' | 'status'>,
  to: OrderStatus,
  actorId: string | null,
  comment?: string,
) {
  try {
    assertTransition(order.status, to);
  } catch (e) {
    if (e instanceof InvalidTransitionError) {
      throw conflict(
        `Die Bestellung kann im Status „${order.status}“ nicht nach „${to}“ wechseln.`,
        'invalid-transition',
        {
          from: order.status,
          to,
        },
      );
    }
    throw e;
  }
  // optimistische Sperre: nur wechseln, wenn der Status noch der erwartete ist
  const updated = await tx
    .update(orders)
    .set({ status: to, updatedAt: new Date() })
    .where(and(eq(orders.id, order.id), eq(orders.status, order.status)))
    .returning({ id: orders.id });
  if (updated.length === 0)
    throw conflict('Die Bestellung wurde zwischenzeitlich geändert.', 'concurrent-update');
  await tx
    .insert(orderStatusHistory)
    .values({ orderId: order.id, fromStatus: order.status, toStatus: to, actorId, comment });
}

/** Kreditrahmen der Firma sperren (SELECT … FOR UPDATE) – serialisiert parallele Bestellungen. */
export async function lockCredit(tx: Tx, companyId: string) {
  const res = await tx.execute<{ limit_cents: number; used_cents: number }>(
    sql`select limit_cents, used_cents from credit_accounts where company_id = ${companyId} for update`,
  );
  const row = res.rows[0];
  if (!row) {
    await tx.insert(creditAccounts).values({ companyId, limitCents: 0 }).onConflictDoNothing();
    return { limitCents: 0, usedCents: 0 };
  }
  return { limitCents: Number(row.limit_cents), usedCents: Number(row.used_cents) };
}

export async function changeCredit(
  tx: DbOrTx,
  companyId: string,
  delta: number,
  type: typeof creditTransactions.$inferInsert.type,
  reference: string,
) {
  await tx
    .update(creditAccounts)
    .set({ usedCents: sql`greatest(0, ${creditAccounts.usedCents} + ${delta})`, updatedAt: new Date() })
    .where(eq(creditAccounts.companyId, companyId));
  await tx.insert(creditTransactions).values({ companyId, type, amountCents: delta, reference });
}

/**
 * Bestellung nach Freigabe in den Auftrag übernehmen: Kreditprüfung in derselben Transaktion.
 * Vorkasse belastet den Kreditrahmen nicht.
 */
export async function submitOrApplyCredit(tx: Tx, order: OrderRow, actorId: string | null, comment?: string) {
  if (order.paymentMethod === 'prepayment') {
    await transition(tx, order, 'awaiting_prepayment', actorId, comment ?? 'Zahlung per Vorkasse');
    return 'awaiting_prepayment' as const;
  }
  const credit = await lockCredit(tx, order.companyId);
  if (fitsCredit(credit.limitCents, credit.usedCents, order.grossCents)) {
    await changeCredit(tx, order.companyId, order.grossCents, 'order', order.orderNumber);
    await transition(tx, order, 'submitted', actorId, comment);
    return 'submitted' as const;
  }
  await transition(
    tx,
    order,
    'credit_hold',
    actorId,
    `Kreditrahmen überschritten (verfügbar ${formatEur(Math.max(0, credit.limitCents - credit.usedCents))})`,
  );
  return 'credit_hold' as const;
}

export async function staffUserIds(tx: DbOrTx, role: 'inside_sales' | 'admin' = 'inside_sales') {
  const rows = await tx
    .select({ id: staffRoles.userId })
    .from(staffRoles)
    .innerJoin(users, eq(users.id, staffRoles.userId))
    .where(and(eq(staffRoles.role, role), eq(users.isActive, true), eq(users.isDemo, false)));
  return rows.map((r) => r.id);
}

export async function placeOrder(tx: Tx, input: PlaceOrderInput, actor: Principal, req?: Request) {
  if (input.lines.length === 0) throw unprocessable('Der Warenkorb ist leer.', 'empty-cart');
  if (input.lines.length > 500) throw unprocessable('Zu viele Positionen (max. 500).', 'too-many-lines');

  const [company] = await tx.select().from(companies).where(eq(companies.id, input.companyId));
  if (!company || company.status !== 'active')
    throw unprocessable('Kundenkonto ist nicht aktiv.', 'company-inactive');

  // Adressen und Kostenstelle müssen zum Unternehmen gehören
  const addrs = await tx
    .select()
    .from(addresses)
    .where(
      and(
        eq(addresses.companyId, input.companyId),
        inArray(addresses.id, [input.shippingAddressId, input.billingAddressId]),
      ),
    );
  const ship = addrs.find((a) => a.id === input.shippingAddressId && a.type === 'shipping');
  const bill = addrs.find((a) => a.id === input.billingAddressId && a.type === 'billing');
  if (!ship) throw unprocessable('Lieferadresse ungültig.', 'invalid-shipping-address');
  if (!bill) throw unprocessable('Rechnungsadresse ungültig.', 'invalid-billing-address');
  if (input.costCenterId) {
    const [cc] = await tx
      .select()
      .from(costCenters)
      .where(
        and(
          eq(costCenters.id, input.costCenterId),
          eq(costCenters.companyId, input.companyId),
          eq(costCenters.isActive, true),
        ),
      );
    if (!cc) throw unprocessable('Kostenstelle ungültig.', 'invalid-cost-center');
  }

  // Artikel, VPE und Preise serverseitig neu ermitteln – Preise aus dem Client werden nie übernommen
  const variantIds = input.lines.map((l) => l.variantId);
  const variants = await tx
    .select({ v: productVariants, p: products, pack: packagingUnits })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .leftJoin(packagingUnits, eq(packagingUnits.variantId, productVariants.id))
    .where(inArray(productVariants.id, variantIds));
  const lineErrors: { variantId: string; message: string }[] = [];
  const normalized: { variantId: string; quantity: number; fixed?: number; v: (typeof variants)[number] }[] =
    [];
  for (const l of input.lines) {
    const v = variants.find((x) => x.v.id === l.variantId);
    if (!v || !v.v.isActive || !v.p.isActive) {
      lineErrors.push({ variantId: l.variantId, message: 'Artikel ist nicht mehr verfügbar.' });
      continue;
    }
    const pk = applyPackaging(
      l.quantity,
      v.pack ?? { quantityPerUnit: 1, minOrderQuantity: 1, unitName: 'Stück' },
    );
    if (!pk.ok) {
      lineErrors.push({
        variantId: l.variantId,
        message: `Mindestbestellmenge ${pk.minimum} ${v.v.baseUnit}.`,
      });
      continue;
    }
    normalized.push({ variantId: l.variantId, quantity: pk.quantity, fixed: l.fixedUnitPriceCents, v });
  }
  if (lineErrors.length)
    throw unprocessable('Einige Positionen sind nicht bestellbar.', 'invalid-lines', { lines: lineErrors });

  const prices = await priceVariants(
    tx,
    input.companyId,
    normalized.map((n) => ({ variantId: n.variantId, quantity: n.quantity })),
  );
  const lines = normalized.map((n, i) => {
    const price = prices.get(n.variantId);
    if (n.fixed == null && !price)
      throw unprocessable(`Für ${n.v.v.sku} ist kein Preis hinterlegt.`, 'no-price');
    const unit = n.fixed ?? price!.unitPriceCents;
    return {
      position: i + 1,
      variantId: n.variantId,
      sku: n.v.v.sku,
      name: `${n.v.p.name} – ${n.v.v.name}`,
      quantity: n.quantity,
      unitPriceCents: unit,
      priceSource: n.fixed != null ? 'quote' : price!.source,
      vatRate: n.v.p.vatRate,
      lineNetCents: unit * n.quantity,
    };
  });
  const sum = totals(lines);

  // Freigabe prüfen
  const [cu] = await tx.select().from(companyUsers).where(eq(companyUsers.userId, input.placedById));
  if (!cu || cu.companyId !== input.companyId)
    throw unprocessable('Besteller gehört nicht zum Kunden.', 'invalid-placer');
  const rules = await tx.select().from(approvalRules).where(eq(approvalRules.companyId, input.companyId));
  const decision = checkApproval({
    orderNetCents: sum.netCents,
    costCenterId: input.costCenterId ?? null,
    userOrderLimitCents: cu.orderLimitCents,
    budget: await budgetFor(tx, input.costCenterId ?? null),
    rules,
    placedByApprover: input.placedByRole !== 'buyer',
  });

  const orderNumber = await nextNumber(tx, 'BP');
  // Status bestimmen. Die Kreditzeile bleibt bis zum Commit gesperrt, damit parallele
  // Bestellungen desselben Kunden den Rahmen nicht gemeinsam überziehen.
  let status: OrderStatus;
  let statusComment = 'Bestellung eingegangen';
  if (decision.required) {
    status = 'pending_approval';
    statusComment = 'Bestellung eingegangen – wartet auf Freigabe';
  } else if (input.paymentMethod === 'prepayment') {
    status = 'awaiting_prepayment';
    statusComment = 'Bestellung eingegangen – Zahlung per Vorkasse';
  } else {
    const credit = await lockCredit(tx, input.companyId);
    if (fitsCredit(credit.limitCents, credit.usedCents, sum.grossCents)) {
      status = 'submitted';
      await changeCredit(tx, input.companyId, sum.grossCents, 'order', orderNumber);
    } else {
      status = 'credit_hold';
      statusComment = `Kreditrahmen überschritten (verfügbar ${formatEur(Math.max(0, credit.limitCents - credit.usedCents))})`;
    }
  }

  const [order] = await tx
    .insert(orders)
    .values({
      orderNumber,
      companyId: input.companyId,
      placedById: input.placedById,
      placedByRepId: input.placedByRepId ?? null,
      status,
      paymentMethod: input.paymentMethod,
      customerReference: input.customerReference ?? null,
      costCenterId: input.costCenterId ?? null,
      shippingAddressId: ship.id,
      billingAddressId: bill.id,
      shippingAddress: snapshot(ship),
      billingAddress: snapshot(bill),
      requestedDeliveryDate: input.requestedDeliveryDate ?? null,
      note: input.note ?? null,
      netCents: sum.netCents,
      vatCents: sum.vatCents,
      grossCents: sum.grossCents,
      agbAcceptedAt: new Date(),
      quoteId: input.quoteId ?? null,
    })
    .returning();
  await tx.insert(orderItems).values(lines.map((l) => ({ ...l, orderId: order!.id })));
  await tx.insert(orderStatusHistory).values({
    orderId: order!.id,
    toStatus: status,
    actorId: actor.apiKey ? null : actor.userId,
    comment: statusComment,
  });

  // Bestand reservieren (Zeilen in fester Reihenfolge sperren, um Deadlocks zu vermeiden)
  const sortedIds = [...new Set(lines.map((l) => l.variantId))].sort();
  await tx
    .select({ id: stockLevels.variantId })
    .from(stockLevels)
    .where(inArray(stockLevels.variantId, sortedIds))
    .orderBy(asc(stockLevels.variantId))
    .for('update');
  for (const l of lines) {
    await tx
      .insert(stockLevels)
      .values({ variantId: l.variantId, onHand: 0, reserved: l.quantity })
      .onConflictDoUpdate({
        target: stockLevels.variantId,
        set: { reserved: sql`${stockLevels.reserved} + ${l.quantity}`, updatedAt: new Date() },
      });
  }

  if (decision.required) {
    await tx.insert(approvalRequests).values({
      orderId: order!.id,
      companyId: input.companyId,
      requestedById: input.placedById,
      ruleId: decision.ruleId,
      reasons: decision.reasons,
    });
    const approvers = await tx
      .select({ id: companyUsers.userId })
      .from(companyUsers)
      .innerJoin(users, eq(users.id, companyUsers.userId))
      .where(
        and(
          eq(companyUsers.companyId, input.companyId),
          ne(companyUsers.role, 'buyer'),
          eq(users.isActive, true),
          ne(users.id, input.placedById),
        ),
      );
    await notify(
      tx,
      approvers.map((a) => a.id),
      {
        type: 'approval.requested',
        title: `Freigabe erforderlich: ${orderNumber}`,
        body: `${formatEur(sum.netCents)} netto – ${decision.reasons[0] ?? ''}`,
        link: `/portal/freigaben`,
      },
    );
  }

  await audit(
    tx,
    actor,
    'order.created',
    'order',
    order!.id,
    { orderNumber, status, netCents: sum.netCents, companyId: input.companyId },
    req,
  );
  await emitEvent(tx, 'order.created', {
    orderId: order!.id,
    orderNumber,
    status,
    companyId: input.companyId,
    netCents: sum.netCents,
  });
  if (status === 'submitted' || status === 'credit_hold') {
    await notify(tx, await staffUserIds(tx), {
      type: status === 'submitted' ? 'order.submitted' : 'order.credit_hold',
      title: status === 'submitted' ? `Neue Bestellung ${orderNumber}` : `Kreditprüfung: ${orderNumber}`,
      body: `${company.name} – ${formatEur(sum.netCents)} netto`,
      link: `/intern/bestellungen/${order!.id}`,
    });
  }
  if (status === 'submitted') await enqueue('erp-export', { orderId: order!.id });
  return { ...order!, status, approvalReasons: decision.reasons };
}

/** Reservierung und Kreditbelastung aufheben (Storno, Ablehnung) */
export async function releaseOrder(tx: Tx, order: OrderRow) {
  const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id));
  for (const i of items) {
    const open = i.quantity - i.shippedQuantity;
    if (open > 0) {
      await tx
        .update(stockLevels)
        .set({ reserved: sql`greatest(0, ${stockLevels.reserved} - ${open})`, updatedAt: new Date() })
        .where(eq(stockLevels.variantId, i.variantId));
    }
  }
  if (['submitted', 'confirmed'].includes(order.status) && order.paymentMethod === 'invoice') {
    await changeCredit(tx, order.companyId, -order.grossCents, 'release', order.orderNumber);
  }
}

export async function loadOrderFor(tx: DbOrTx, user: Principal, id: string, lock = false) {
  const q = tx.select().from(orders).where(eq(orders.id, id));
  const [o] = lock ? await q.for('update') : await q;
  if (!o) throw notFound('Bestellung');
  // Mandantentrennung: Kunden sehen nur Bestellungen ihrer Firma – unabhängig von der übergebenen ID
  if (user.kind === 'customer' && o.companyId !== user.companyId) throw notFound('Bestellung');
  return o;
}

export async function orderDetail(tx: DbOrTx, order: OrderRow) {
  const [items, history, approval, placedBy] = await Promise.all([
    tx.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(asc(orderItems.position)),
    tx
      .select({
        h: orderStatusHistory,
        actorName: sql<string | null>`${users.firstName} || ' ' || ${users.lastName}`,
      })
      .from(orderStatusHistory)
      .leftJoin(users, eq(users.id, orderStatusHistory.actorId))
      .where(eq(orderStatusHistory.orderId, order.id))
      .orderBy(asc(orderStatusHistory.createdAt)),
    tx.select().from(approvalRequests).where(eq(approvalRequests.orderId, order.id)),
    tx
      .select({ name: sql<string>`${users.firstName} || ' ' || ${users.lastName}`, email: users.email })
      .from(users)
      .where(eq(users.id, order.placedById)),
  ]);
  const [company] = await tx
    .select({ name: companies.name, customerNumber: companies.customerNumber })
    .from(companies)
    .where(eq(companies.id, order.companyId));
  const cc = order.costCenterId
    ? (await tx.select().from(costCenters).where(eq(costCenters.id, order.costCenterId)))[0]
    : null;
  return {
    ...order,
    company,
    costCenter: cc ? { id: cc.id, code: cc.code, name: cc.name } : null,
    placedBy: placedBy[0] ?? null,
    items,
    history: history.map((h) => ({ ...h.h, actorName: h.actorName })),
    approval: approval[0] ?? null,
    vatBreakdown: totals(items).breakdown,
  };
}
