import { and, eq } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';
import { companies, salesRepAssignments } from '../db/schema/index.js';
import { hasRole, type Principal } from '../lib/auth.js';
import { forbidden, notFound } from '../lib/problem.js';

/**
 * Prüft, ob die Person auf Daten eines Kunden zugreifen darf.
 * Kunden: nur das eigene Unternehmen (aus der Sitzung).
 * Innendienst/Admin: alle. Außendienst: nur zugewiesene Kunden.
 */
export async function assertCompanyAccess(tx: DbOrTx, user: Principal, companyId: string) {
  if (user.kind === 'customer') {
    if (user.companyId !== companyId) throw notFound('Kunde');
    return;
  }
  if (hasRole(user, 'admin', 'inside_sales')) {
    const [c] = await tx.select({ id: companies.id }).from(companies).where(eq(companies.id, companyId));
    if (!c) throw notFound('Kunde');
    return;
  }
  if (hasRole(user, 'field_sales')) {
    const [a] = await tx
      .select()
      .from(salesRepAssignments)
      .where(and(eq(salesRepAssignments.userId, user.userId), eq(salesRepAssignments.companyId, companyId)));
    if (!a) throw forbidden('Dieser Kunde ist Ihnen nicht zugeordnet.', 'not-assigned');
    return;
  }
  throw forbidden();
}

/** Unternehmen, dessen Preise gezeigt werden: Kunde = eigenes, intern = optional gewählter Kunde */
export async function pricingCompany(
  tx: DbOrTx,
  user: Principal,
  requested?: string,
): Promise<string | null> {
  if (user.kind === 'customer') return user.companyId;
  if (!requested) return null;
  await assertCompanyAccess(tx, user, requested);
  return requested;
}
