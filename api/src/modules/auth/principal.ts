import { eq } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import { companies, companyUsers, staffRoles, users } from '../../db/schema/index.js';
import type { Principal, Role } from '../../lib/auth.js';
import { forbidden } from '../../lib/problem.js';

export const companyRoleToRole = { buyer: 'buyer', approver: 'approver', admin: 'customer_admin' } as const;

/** Baut die Sitzungsidentität aus der Datenbank (bei Login und jedem Refresh). */
export async function buildPrincipal(tx: DbOrTx, userId: string): Promise<Principal> {
  const [u] = await tx.select().from(users).where(eq(users.id, userId));
  if (!u || !u.isActive || u.deletedAt) throw forbidden('Konto ist deaktiviert.', 'account-disabled');
  const name = `${u.firstName} ${u.lastName}`;
  if (u.kind === 'staff') {
    const roles = await tx
      .select({ role: staffRoles.role })
      .from(staffRoles)
      .where(eq(staffRoles.userId, u.id));
    return {
      userId: u.id,
      kind: 'staff',
      email: u.email,
      name,
      roles: roles.map((r) => r.role as Role),
      companyId: null,
      isDemo: u.isDemo,
    };
  }
  const [cu] = await tx
    .select({ role: companyUsers.role, companyId: companyUsers.companyId, status: companies.status })
    .from(companyUsers)
    .innerJoin(companies, eq(companies.id, companyUsers.companyId))
    .where(eq(companyUsers.userId, u.id));
  if (!cu) throw forbidden('Konto ist keinem Unternehmen zugeordnet.', 'no-company');
  if (cu.status === 'pending') {
    throw forbidden(
      'Ihr Unternehmen wird noch geprüft. Wir melden uns nach der Freischaltung.',
      'company-pending',
    );
  }
  if (cu.status === 'blocked') throw forbidden('Das Kundenkonto ist gesperrt.', 'company-blocked');
  const role = companyRoleToRole[cu.role];
  return {
    userId: u.id,
    kind: 'customer',
    email: u.email,
    name,
    roles: [role],
    companyId: cu.companyId,
    isDemo: u.isDemo,
  };
}
