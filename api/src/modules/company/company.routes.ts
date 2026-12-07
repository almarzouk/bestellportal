import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import {
  addresses,
  approvalRules,
  budgets,
  companies,
  companyUsers,
  costCenters,
  creditAccounts,
  paymentTerms,
  users,
} from '../../db/schema/index.js';
import type { DbOrTx } from '../../db/client.js';
import { audit } from '../../lib/audit.js';
import { hashPassword, randomToken, sha256 } from '../../lib/auth.js';
import { berlinDate, monthStart } from '../../lib/dates.js';
import { idParam, route } from '../../lib/http.js';
import { conflict, notFound, unprocessable } from '../../lib/problem.js';
import { budgetSpent } from '../../services/budget.service.js';

export const companyRouter = Router();
const B = '/company';
const ADMIN = { kind: 'customer', roles: ['customer_admin'] } as const;
const ANY_CUSTOMER = { kind: 'customer' } as const;

route(companyRouter, B, {
  method: 'get',
  path: '/',
  tag: 'company',
  summary: 'Eigenes Unternehmen mit Kreditrahmen und Zahlungsbedingung',
  access: ANY_CUSTOMER,
  handler: async ({ user, db }) => {
    const [c] = await db
      .select({ company: companies, term: paymentTerms, credit: creditAccounts })
      .from(companies)
      .leftJoin(paymentTerms, eq(paymentTerms.id, companies.paymentTermId))
      .leftJoin(creditAccounts, eq(creditAccounts.companyId, companies.id))
      .where(eq(companies.id, user.companyId!));
    if (!c) throw notFound('Unternehmen');
    return { ...c.company, paymentTerm: c.term, credit: c.credit };
  },
});

route(companyRouter, B, {
  method: 'patch',
  path: '/',
  tag: 'company',
  summary: 'Kontaktdaten des Unternehmens ändern',
  access: ADMIN,
  body: z.object({ email: z.string().email().optional(), phone: z.string().max(40).nullable().optional() }),
  handler: async ({ user, db, body, req }) => {
    await db.update(companies).set(body).where(eq(companies.id, user.companyId!));
    await audit(db, user, 'company.updated', 'company', user.companyId, body, req);
    return { ok: true };
  },
});

// ---------------------------------------------------------------- Benutzer

const roleEnum = z.enum(['buyer', 'approver', 'admin']);

route(companyRouter, B, {
  method: 'get',
  path: '/users',
  tag: 'company',
  summary: 'Benutzer des Unternehmens',
  access: ADMIN,
  handler: async ({ user, db }) =>
    db
      .select({
        id: users.id,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        phone: users.phone,
        isActive: users.isActive,
        lastLoginAt: users.lastLoginAt,
        invitePending: sql<boolean>`${users.inviteTokenHash} is not null`,
        role: companyUsers.role,
        jobTitle: companyUsers.jobTitle,
        orderLimitCents: companyUsers.orderLimitCents,
        defaultCostCenterId: companyUsers.defaultCostCenterId,
      })
      .from(companyUsers)
      .innerJoin(users, eq(users.id, companyUsers.userId))
      .where(and(eq(companyUsers.companyId, user.companyId!), isNull(users.deletedAt)))
      .orderBy(asc(users.lastName)),
});

route(companyRouter, B, {
  method: 'post',
  path: '/users',
  tag: 'company',
  summary: 'Benutzer einladen (Einladungslink 7 Tage gültig)',
  access: ADMIN,
  status: 201,
  body: z.object({
    email: z.string().trim().email().max(200),
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    role: roleEnum,
    jobTitle: z.string().max(80).optional(),
    orderLimitCents: z.number().int().min(0).nullable().optional(),
    defaultCostCenterId: z.string().uuid().nullable().optional(),
  }),
  handler: async ({ user, db, body, req }) => {
    const [exists] = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.email}) = lower(${body.email})`);
    if (exists) throw conflict('E-Mail-Adresse ist bereits vergeben.', 'email-taken');
    if (body.defaultCostCenterId) await ownCostCenter(db, user.companyId!, body.defaultCostCenterId);
    const token = randomToken();
    const created = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({
          email: body.email,
          firstName: body.firstName,
          lastName: body.lastName,
          kind: 'customer',
          passwordHash: await hashPassword(randomToken()),
          inviteTokenHash: sha256(token),
          inviteExpiresAt: new Date(Date.now() + 7 * 86400_000),
        })
        .returning();
      await tx.insert(companyUsers).values({
        userId: u!.id,
        companyId: user.companyId!,
        role: body.role,
        jobTitle: body.jobTitle,
        orderLimitCents: body.orderLimitCents ?? null,
        defaultCostCenterId: body.defaultCostCenterId ?? null,
      });
      await audit(
        tx,
        user,
        'company.user_invited',
        'user',
        u!.id,
        { email: body.email, role: body.role },
        req,
      );
      return u!;
    });
    // In Produktion per E-Mail; hier zusätzlich in der Antwort, damit die Demo ohne SMTP funktioniert.
    return { id: created.id, inviteUrl: `/einladung?token=${token}` };
  },
});

route(companyRouter, B, {
  method: 'patch',
  path: '/users/:id',
  tag: 'company',
  summary: 'Rolle, Bestelllimit, Kostenstelle oder Status eines Benutzers ändern',
  access: ADMIN,
  params: idParam,
  body: z.object({
    role: roleEnum.optional(),
    jobTitle: z.string().max(80).nullable().optional(),
    orderLimitCents: z.number().int().min(0).nullable().optional(),
    defaultCostCenterId: z.string().uuid().nullable().optional(),
    isActive: z.boolean().optional(),
  }),
  handler: async ({ user, db, params, body, req }) => {
    const [cu] = await db
      .select()
      .from(companyUsers)
      .where(and(eq(companyUsers.userId, params.id), eq(companyUsers.companyId, user.companyId!)));
    if (!cu) throw notFound('Benutzer');
    if (params.id === user.userId && ((body.role && body.role !== 'admin') || body.isActive === false)) {
      throw unprocessable('Sie können sich nicht selbst herabstufen oder deaktivieren.', 'self-demotion');
    }
    if (body.defaultCostCenterId) await ownCostCenter(db, user.companyId!, body.defaultCostCenterId);
    const { isActive, ...cuPatch } = body;
    await db.transaction(async (tx) => {
      if (Object.keys(cuPatch).length)
        await tx.update(companyUsers).set(cuPatch).where(eq(companyUsers.userId, params.id));
      if (isActive !== undefined) await tx.update(users).set({ isActive }).where(eq(users.id, params.id));
      await audit(tx, user, 'company.user_updated', 'user', params.id, body, req);
    });
    return { ok: true };
  },
});

// ---------------------------------------------------------------- Adressen

const addressBody = z.object({
  type: z.enum(['billing', 'shipping']),
  label: z.string().trim().min(1).max(80),
  recipient: z.string().trim().min(1).max(160),
  street: z.string().trim().min(3).max(120),
  postalCode: z.string().regex(/^\d{5}$/),
  city: z.string().trim().min(2).max(80),
  country: z.string().length(2).default('DE'),
  isDefault: z.boolean().default(false),
  deliveryNotes: z.string().max(300).nullable().optional(),
});

route(companyRouter, B, {
  method: 'get',
  path: '/addresses',
  tag: 'company',
  summary: 'Rechnungs- und Lieferadressen',
  access: ANY_CUSTOMER,
  handler: async ({ user, db }) =>
    db
      .select()
      .from(addresses)
      .where(eq(addresses.companyId, user.companyId!))
      .orderBy(asc(addresses.type), asc(addresses.label)),
});

route(companyRouter, B, {
  method: 'post',
  path: '/addresses',
  tag: 'company',
  summary: 'Adresse anlegen',
  access: ADMIN,
  status: 201,
  body: addressBody,
  handler: async ({ user, db, body }) =>
    db.transaction(async (tx) => {
      if (body.isDefault) {
        await tx
          .update(addresses)
          .set({ isDefault: false })
          .where(and(eq(addresses.companyId, user.companyId!), eq(addresses.type, body.type)));
      }
      const [a] = await tx
        .insert(addresses)
        .values({ ...body, companyId: user.companyId! })
        .returning();
      return a;
    }),
});

route(companyRouter, B, {
  method: 'patch',
  path: '/addresses/:id',
  tag: 'company',
  summary: 'Adresse ändern',
  access: ADMIN,
  params: idParam,
  body: addressBody.partial(),
  handler: async ({ user, db, params, body }) =>
    db.transaction(async (tx) => {
      const [a] = await tx
        .select()
        .from(addresses)
        .where(and(eq(addresses.id, params.id), eq(addresses.companyId, user.companyId!)));
      if (!a) throw notFound('Adresse');
      if (body.isDefault) {
        await tx
          .update(addresses)
          .set({ isDefault: false })
          .where(and(eq(addresses.companyId, user.companyId!), eq(addresses.type, body.type ?? a.type)));
      }
      const [u] = await tx.update(addresses).set(body).where(eq(addresses.id, a.id)).returning();
      return u;
    }),
});

route(companyRouter, B, {
  method: 'delete',
  path: '/addresses/:id',
  tag: 'company',
  summary: 'Adresse löschen',
  access: ADMIN,
  params: idParam,
  handler: async ({ user, db, params }) => {
    const [a] = await db
      .select()
      .from(addresses)
      .where(and(eq(addresses.id, params.id), eq(addresses.companyId, user.companyId!)));
    if (!a) throw notFound('Adresse');
    const [{ n } = { n: 0 }] = await db
      .select({ n: sql<number>`count(*)` })
      .from(addresses)
      .where(
        and(eq(addresses.companyId, user.companyId!), eq(addresses.type, a.type), ne(addresses.id, a.id)),
      );
    if (Number(n) === 0)
      throw unprocessable('Die letzte Adresse dieses Typs kann nicht gelöscht werden.', 'last-address');
    // Bestellungen speichern eine Kopie der Adresse; die Referenz wird gelöst
    await db.execute(sql`update orders set shipping_address_id = null where shipping_address_id = ${a.id}`);
    await db.execute(sql`update orders set billing_address_id = null where billing_address_id = ${a.id}`);
    await db.delete(addresses).where(eq(addresses.id, a.id));
    return undefined;
  },
});

// ---------------------------------------------------------------- Kostenstellen & Budgets

async function ownCostCenter(db: DbOrTx, companyId: string, id: string) {
  const [cc] = await db
    .select()
    .from(costCenters)
    .where(and(eq(costCenters.id, id), eq(costCenters.companyId, companyId)));
  if (!cc) throw notFound('Kostenstelle');
  return cc;
}

route(companyRouter, B, {
  method: 'get',
  path: '/cost-centers',
  tag: 'company',
  summary: 'Kostenstellen mit Budget und Verbrauch im laufenden Monat',
  access: ANY_CUSTOMER,
  query: z.object({
    month: z
      .string()
      .regex(/^\d{4}-\d{2}$/)
      .optional(),
  }),
  handler: async ({ user, db, query }) => {
    const month = query.month ? `${query.month}-01` : monthStart(berlinDate());
    const ccs = await db
      .select()
      .from(costCenters)
      .where(eq(costCenters.companyId, user.companyId!))
      .orderBy(asc(costCenters.code));
    const bs = await db
      .select()
      .from(budgets)
      .where(and(eq(budgets.companyId, user.companyId!), eq(budgets.month, month)));
    return Promise.all(
      ccs.map(async (cc) => {
        const b = bs.find((x) => x.costCenterId === cc.id);
        return {
          ...cc,
          month,
          budgetCents: b?.amountCents ?? null,
          spentCents: await budgetSpent(db, cc.id, month),
        };
      }),
    );
  },
});

route(companyRouter, B, {
  method: 'post',
  path: '/cost-centers',
  tag: 'company',
  summary: 'Kostenstelle anlegen',
  access: ADMIN,
  status: 201,
  body: z.object({ code: z.string().trim().min(1).max(20), name: z.string().trim().min(1).max(80) }),
  handler: async ({ user, db, body }) => {
    const [dup] = await db
      .select()
      .from(costCenters)
      .where(and(eq(costCenters.companyId, user.companyId!), eq(costCenters.code, body.code)));
    if (dup) throw conflict('Kostenstellen-Nummer existiert bereits.', 'duplicate-code');
    const [cc] = await db
      .insert(costCenters)
      .values({ ...body, companyId: user.companyId! })
      .returning();
    return cc;
  },
});

route(companyRouter, B, {
  method: 'patch',
  path: '/cost-centers/:id',
  tag: 'company',
  summary: 'Kostenstelle ändern oder deaktivieren',
  access: ADMIN,
  params: idParam,
  body: z.object({ name: z.string().trim().min(1).max(80).optional(), isActive: z.boolean().optional() }),
  handler: async ({ user, db, params, body }) => {
    await ownCostCenter(db, user.companyId!, params.id);
    const [cc] = await db.update(costCenters).set(body).where(eq(costCenters.id, params.id)).returning();
    return cc;
  },
});

route(companyRouter, B, {
  method: 'put',
  path: '/budgets',
  tag: 'company',
  summary: 'Monatsbudget einer Kostenstelle setzen',
  access: ADMIN,
  body: z.object({
    costCenterId: z.string().uuid(),
    month: z.string().regex(/^\d{4}-\d{2}$/),
    amountCents: z.number().int().min(0).max(1_000_000_000),
  }),
  handler: async ({ user, db, body, req }) => {
    await ownCostCenter(db, user.companyId!, body.costCenterId);
    const month = `${body.month}-01`;
    await db
      .insert(budgets)
      .values({
        companyId: user.companyId!,
        costCenterId: body.costCenterId,
        month,
        amountCents: body.amountCents,
      })
      .onConflictDoUpdate({
        target: [budgets.costCenterId, budgets.month],
        set: { amountCents: body.amountCents },
      });
    await audit(db, user, 'company.budget_set', 'cost_center', body.costCenterId, body, req);
    return { ok: true };
  },
});

// ---------------------------------------------------------------- Freigaberegeln

const ruleBody = z.object({
  name: z.string().trim().min(1).max(80),
  costCenterId: z.string().uuid().nullable().optional(),
  minOrderCents: z.number().int().min(0).nullable().optional(),
  whenBudgetExceeded: z.boolean().default(false),
  approverUserId: z.string().uuid().nullable().optional(),
  isActive: z.boolean().default(true),
});

route(companyRouter, B, {
  method: 'get',
  path: '/approval-rules',
  tag: 'company',
  summary: 'Freigaberegeln',
  access: ANY_CUSTOMER,
  handler: async ({ user, db }) =>
    db.select().from(approvalRules).where(eq(approvalRules.companyId, user.companyId!)),
});

async function validateRule(db: DbOrTx, companyId: string, body: Partial<z.infer<typeof ruleBody>>) {
  if (body.costCenterId) await ownCostCenter(db, companyId, body.costCenterId);
  if (body.approverUserId) {
    const [a] = await db
      .select()
      .from(companyUsers)
      .where(
        and(
          eq(companyUsers.userId, body.approverUserId),
          eq(companyUsers.companyId, companyId),
          ne(companyUsers.role, 'buyer'),
        ),
      );
    if (!a)
      throw unprocessable(
        'Freigebende Person muss Freigeber oder Kundenadmin im eigenen Unternehmen sein.',
        'invalid-approver',
      );
  }
}

route(companyRouter, B, {
  method: 'post',
  path: '/approval-rules',
  tag: 'company',
  summary: 'Freigaberegel anlegen',
  access: ADMIN,
  status: 201,
  body: ruleBody.refine(
    (b) => b.minOrderCents != null || b.whenBudgetExceeded,
    'Mindestens Bestellwert oder Budgetprüfung angeben',
  ),
  handler: async ({ user, db, body, req }) => {
    await validateRule(db, user.companyId!, body);
    const [r] = await db
      .insert(approvalRules)
      .values({ ...body, companyId: user.companyId! })
      .returning();
    await audit(db, user, 'company.approval_rule_created', 'approval_rule', r!.id, body, req);
    return r;
  },
});

route(companyRouter, B, {
  method: 'patch',
  path: '/approval-rules/:id',
  tag: 'company',
  summary: 'Freigaberegel ändern',
  access: ADMIN,
  params: idParam,
  body: ruleBody.partial(),
  handler: async ({ user, db, params, body, req }) => {
    await validateRule(db, user.companyId!, body);
    const [r] = await db
      .update(approvalRules)
      .set(body)
      .where(and(eq(approvalRules.id, params.id), eq(approvalRules.companyId, user.companyId!)))
      .returning();
    if (!r) throw notFound('Freigaberegel');
    await audit(db, user, 'company.approval_rule_updated', 'approval_rule', r.id, body, req);
    return r;
  },
});

route(companyRouter, B, {
  method: 'delete',
  path: '/approval-rules/:id',
  tag: 'company',
  summary: 'Freigaberegel löschen',
  access: ADMIN,
  params: idParam,
  handler: async ({ user, db, params }) => {
    const r = await db
      .delete(approvalRules)
      .where(and(eq(approvalRules.id, params.id), eq(approvalRules.companyId, user.companyId!)))
      .returning({ id: approvalRules.id });
    if (r.length === 0) throw notFound('Freigaberegel');
    return undefined;
  },
});

/** Einladung annehmen und Passwort setzen (öffentlich, per Token) */
export const inviteRouter = Router();
route(inviteRouter, '/auth', {
  method: 'post',
  path: '/accept-invite',
  tag: 'auth',
  summary: 'Einladung annehmen und Passwort setzen',
  access: { kind: 'public' },
  body: z.object({ token: z.string().min(20).max(100), password: z.string().min(10).max(200) }),
  handler: async ({ db, body }) => {
    const [u] = await db
      .select()
      .from(users)
      .where(eq(users.inviteTokenHash, sha256(body.token)));
    if (!u || !u.inviteExpiresAt || u.inviteExpiresAt < new Date()) {
      throw unprocessable('Der Einladungslink ist ungültig oder abgelaufen.', 'invite-invalid');
    }
    await db
      .update(users)
      .set({ passwordHash: await hashPassword(body.password), inviteTokenHash: null, inviteExpiresAt: null })
      .where(eq(users.id, u.id));
    return { ok: true, email: u.email };
  },
});
