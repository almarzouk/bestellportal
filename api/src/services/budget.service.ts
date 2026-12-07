import { and, eq, notInArray, sql } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';
import { budgets, orders } from '../db/schema/index.js';
import { berlinDate, monthStart } from '../lib/dates.js';

export function nextMonthStart(month: string) {
  const d = new Date(`${month}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1, 1);
  return d.toISOString().slice(0, 10);
}

/** Verbrauch (netto) einer Kostenstelle im Monat: alle nicht abgelehnten/stornierten Bestellungen */
export async function budgetSpent(tx: DbOrTx, costCenterId: string, month = monthStart(berlinDate())) {
  const [r] = await tx
    .select({ spent: sql<number>`coalesce(sum(${orders.netCents}), 0)` })
    .from(orders)
    .where(
      and(
        eq(orders.costCenterId, costCenterId),
        sql`(${orders.createdAt} at time zone 'Europe/Berlin')::date >= ${month}::date`,
        sql`(${orders.createdAt} at time zone 'Europe/Berlin')::date < ${nextMonthStart(month)}::date`,
        notInArray(orders.status, ['rejected', 'cancelled']),
      ),
    );
  return Number(r?.spent ?? 0);
}

export async function budgetFor(tx: DbOrTx, costCenterId: string | null, month = monthStart(berlinDate())) {
  if (!costCenterId) return null;
  const [b] = await tx
    .select()
    .from(budgets)
    .where(and(eq(budgets.costCenterId, costCenterId), eq(budgets.month, month)));
  if (!b) return null;
  return { amountCents: b.amountCents, spentCents: await budgetSpent(tx, costCenterId, month) };
}
