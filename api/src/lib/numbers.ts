import { sql } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';

/**
 * Lückenlose, fortlaufende Belegnummern (z. B. RE-2026-000123). Die Zeile wird
 * in der laufenden Transaktion gesperrt; ein Rollback gibt die Nummer wieder frei.
 */
export async function nextNumber(
  tx: DbOrTx,
  prefix: string,
  year = new Date().getFullYear(),
): Promise<string> {
  const key = `${prefix}-${year}`;
  const res = await tx.execute<{ value: number }>(sql`
    insert into number_sequences (key, value) values (${key}, 1)
    on conflict (key) do update set value = number_sequences.value + 1
    returning value`);
  const value = Number(res.rows[0]!.value);
  return `${key}-${String(value).padStart(6, '0')}`;
}
