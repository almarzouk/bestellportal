import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import {
  addresses,
  companies,
  companyUsers,
  notifications,
  orders,
  refreshTokens,
  users,
  visitNotes,
  approvalRequests,
  auditEvents,
} from '../../db/schema/index.js';
import { audit } from '../../lib/audit.js';
import {
  ACCESS_TTL_SECONDS,
  REFRESH_TTL_DAYS,
  hashPassword,
  randomToken,
  sha256,
  signAccessToken,
  verifyPassword,
  type Principal,
} from '../../lib/auth.js';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '../../lib/auth-middleware.js';
import { route } from '../../lib/http.js';
import { nextNumber } from '../../lib/numbers.js';
import { conflict, notFound, Problem, unauthorized, unprocessable } from '../../lib/problem.js';
import { buildPrincipal } from './principal.js';
import { db } from '../../db/client.js';
import { DEMO_ACCOUNTS } from '../../seed/demo-accounts.js';

export const authRouter = Router();
export const meRouter = Router();

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

function setAuthCookies(res: Response, access: string, refresh: string) {
  const base = { httpOnly: true, secure: env.COOKIE_SECURE, sameSite: 'lax' as const };
  res.cookie(ACCESS_COOKIE, access, { ...base, path: '/', maxAge: ACCESS_TTL_SECONDS * 1000 });
  res.cookie(REFRESH_COOKIE, refresh, {
    ...base,
    path: '/api/v1/auth',
    maxAge: REFRESH_TTL_DAYS * 86400_000,
  });
}
function clearAuthCookies(res: Response) {
  const base = { httpOnly: true, secure: env.COOKIE_SECURE, sameSite: 'lax' as const };
  res.clearCookie(ACCESS_COOKIE, { ...base, path: '/' });
  res.clearCookie(REFRESH_COOKIE, { ...base, path: '/api/v1/auth' });
}

async function issueSession(res: Response, p: Principal, family: string = crypto.randomUUID()) {
  const refresh = randomToken();
  await db.insert(refreshTokens).values({
    userId: p.userId,
    family,
    tokenHash: sha256(refresh),
    expiresAt: new Date(Date.now() + REFRESH_TTL_DAYS * 86400_000),
  });
  setAuthCookies(res, await signAccessToken(p), refresh);
}

export const meSchema = z
  .object({
    userId: z.string(),
    kind: z.enum(['customer', 'staff']),
    email: z.string(),
    name: z.string(),
    roles: z.array(z.string()),
    companyId: z.string().nullable(),
    companyName: z.string().nullable(),
    customerNumber: z.string().nullable(),
    isDemo: z.boolean(),
    locale: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    phone: z.string().nullable(),
  })
  .openapi('Me');

async function me(p: Principal) {
  const [u] = await db
    .select({
      locale: users.locale,
      firstName: users.firstName,
      lastName: users.lastName,
      phone: users.phone,
    })
    .from(users)
    .where(eq(users.id, p.userId));
  let companyName: string | null = null;
  let customerNumber: string | null = null;
  if (p.companyId) {
    const [c] = await db
      .select({ name: companies.name, nr: companies.customerNumber })
      .from(companies)
      .where(eq(companies.id, p.companyId));
    companyName = c?.name ?? null;
    customerNumber = c?.nr ?? null;
  }
  const { apiKey: _apiKey, ...rest } = p;
  return {
    ...rest,
    companyName,
    customerNumber,
    locale: u?.locale ?? 'de',
    firstName: u?.firstName ?? '',
    lastName: u?.lastName ?? '',
    phone: u?.phone ?? null,
  };
}

route(authRouter, '/auth', {
  method: 'post',
  path: '/login',
  tag: 'auth',
  summary: 'Anmelden (setzt httpOnly-Cookies)',
  access: { kind: 'public' },
  body: z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) }),
  response: meSchema,
  handler: async ({ body, res, req }) => {
    const [u] = await db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = lower(${body.email})`);
    const invalid = () =>
      new Problem(401, 'Anmeldung fehlgeschlagen', 'E-Mail oder Passwort ist falsch.', 'invalid-credentials');
    if (!u || u.deletedAt) {
      await verifyPassword(
        '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$7j1T9n6s1+3YfS3tG2C9yJm3oQ0m1o3o6m8m2Y7g8Ck',
        body.password,
      );
      throw invalid();
    }
    if (u.lockedUntil && u.lockedUntil > new Date()) {
      throw new Problem(
        429,
        'Konto vorübergehend gesperrt',
        `Zu viele Fehlversuche. Bitte in ${LOCK_MINUTES} Minuten erneut versuchen.`,
        'account-locked',
      );
    }
    if (!(await verifyPassword(u.passwordHash, body.password))) {
      const failed = u.failedLogins + 1;
      await db
        .update(users)
        .set({
          failedLogins: failed >= MAX_FAILED ? 0 : failed,
          lockedUntil: failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
        })
        .where(eq(users.id, u.id));
      throw invalid();
    }
    const p = await buildPrincipal(db, u.id);
    await db
      .update(users)
      .set({ failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() })
      .where(eq(users.id, u.id));
    await issueSession(res, p);
    await audit(db, p, 'auth.login', 'user', p.userId, {}, req);
    return me(p);
  },
});

route(authRouter, '/auth', {
  method: 'post',
  path: '/refresh',
  tag: 'auth',
  summary: 'Sitzung verlängern (Refresh-Token wird bei jeder Nutzung rotiert)',
  access: { kind: 'public' },
  handler: async ({ req, res }) => {
    const token = (req.cookies as Record<string, string>)[REFRESH_COOKIE];
    if (!token) throw unauthorized();
    const [row] = await db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, sha256(token)));
    if (!row || row.revokedAt || row.expiresAt < new Date()) {
      clearAuthCookies(res);
      throw unauthorized('Sitzung abgelaufen.');
    }
    if (row.usedAt) {
      // Wiederverwendung eines rotierten Tokens: ganze Familie widerrufen (Token-Diebstahl)
      await db
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(eq(refreshTokens.family, row.family));
      clearAuthCookies(res);
      throw unauthorized('Sitzung wurde aus Sicherheitsgründen beendet.');
    }
    const used = await db
      .update(refreshTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(refreshTokens.id, row.id), isNull(refreshTokens.usedAt)))
      .returning({ id: refreshTokens.id });
    if (used.length === 0) throw unauthorized('Sitzung abgelaufen.');
    const p = await buildPrincipal(db, row.userId);
    await issueSession(res, p, row.family);
    return me(p);
  },
});

route(authRouter, '/auth', {
  method: 'post',
  path: '/logout',
  tag: 'auth',
  summary: 'Abmelden',
  access: { kind: 'public' },
  handler: async ({ req, res }) => {
    const token = (req.cookies as Record<string, string>)[REFRESH_COOKIE];
    if (token) {
      const [row] = await db
        .select()
        .from(refreshTokens)
        .where(eq(refreshTokens.tokenHash, sha256(token)));
      if (row)
        await db
          .update(refreshTokens)
          .set({ revokedAt: new Date() })
          .where(eq(refreshTokens.family, row.family));
    }
    clearAuthCookies(res);
    return undefined;
  },
});

route(authRouter, '/auth', {
  method: 'get',
  path: '/me',
  tag: 'auth',
  summary: 'Aktuelle Person',
  access: { kind: 'user' },
  response: meSchema,
  handler: async ({ user }) => me(user),
});

route(authRouter, '/auth', {
  method: 'get',
  path: '/demo-accounts',
  tag: 'auth',
  summary: 'Öffentliche Demo-Zugänge (nur im Demo-Modus)',
  access: { kind: 'public' },
  handler: async () => (env.DEMO_MODE ? DEMO_ACCOUNTS : []),
});

const vatIdRe = /^DE\d{9}$/;
route(authRouter, '/auth', {
  method: 'post',
  path: '/register',
  tag: 'auth',
  summary: 'Geschäftskunde registrieren (Freischaltung nach Prüfung)',
  access: { kind: 'public' },
  status: 201,
  body: z.object({
    company: z.object({
      name: z.string().trim().min(2).max(160),
      legalForm: z.string().trim().max(40).optional(),
      vatId: z
        .string()
        .trim()
        .transform((v) => v.replace(/\s/g, '').toUpperCase())
        .refine((v) => vatIdRe.test(v), 'USt-IdNr. im Format DE123456789'),
      commercialRegister: z.string().trim().max(80).optional(),
      industry: z.string().trim().max(80).optional(),
      phone: z.string().trim().max(40).optional(),
      street: z.string().trim().min(3).max(120),
      postalCode: z.string().regex(/^\d{5}$/, 'PLZ mit 5 Ziffern'),
      city: z.string().trim().min(2).max(80),
    }),
    user: z.object({
      firstName: z.string().trim().min(1).max(80),
      lastName: z.string().trim().min(1).max(80),
      email: z.string().trim().email().max(200),
      password: z.string().min(10).max(200),
    }),
    acceptPrivacy: z.literal(true),
  }),
  handler: async ({ body, req }) => {
    const [exists] = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.email}) = lower(${body.user.email})`);
    if (exists) throw conflict('Für diese E-Mail-Adresse besteht bereits ein Konto.', 'email-taken');
    const passwordHash = await hashPassword(body.user.password);
    return db.transaction(async (tx) => {
      const customerNumber = 'K' + String(Number((await nextNumber(tx, 'K', 0)).slice('K-0-'.length)));
      const [c] = await tx
        .insert(companies)
        .values({
          customerNumber,
          name: body.company.name,
          legalForm: body.company.legalForm,
          vatId: body.company.vatId,
          commercialRegister: body.company.commercialRegister,
          industry: body.company.industry,
          phone: body.company.phone,
          email: body.user.email,
          status: 'pending',
        })
        .returning();
      const [u] = await tx
        .insert(users)
        .values({
          email: body.user.email,
          passwordHash,
          firstName: body.user.firstName,
          lastName: body.user.lastName,
          kind: 'customer',
        })
        .returning();
      await tx.insert(companyUsers).values({ userId: u!.id, companyId: c!.id, role: 'admin' });
      for (const type of ['billing', 'shipping'] as const) {
        await tx.insert(addresses).values({
          companyId: c!.id,
          type,
          label: type === 'billing' ? 'Rechnungsadresse' : 'Hauptlager',
          recipient: body.company.name,
          street: body.company.street,
          postalCode: body.company.postalCode,
          city: body.company.city,
          isDefault: true,
        });
      }
      await audit(tx, null, 'company.registered', 'company', c!.id, { companyId: c!.id, name: c!.name }, req);
      return { companyId: c!.id, customerNumber, status: 'pending' as const };
    });
  },
});

// ---------------------------------------------------------------- Profil, DSGVO, Benachrichtigungen

route(meRouter, '/me', {
  method: 'patch',
  path: '/',
  tag: 'me',
  summary: 'Eigenes Profil ändern',
  access: { kind: 'user' },
  body: z.object({
    firstName: z.string().trim().min(1).max(80).optional(),
    lastName: z.string().trim().min(1).max(80).optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    locale: z.enum(['de', 'en']).optional(),
  }),
  handler: async ({ user, body }) => {
    await db.update(users).set(body).where(eq(users.id, user.userId));
    return { ok: true };
  },
});

route(meRouter, '/me', {
  method: 'post',
  path: '/password',
  tag: 'me',
  summary: 'Passwort ändern (beendet alle anderen Sitzungen)',
  access: { kind: 'user' },
  body: z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(10).max(200) }),
  handler: async ({ user, body, req, res }) => {
    const [u] = await db.select().from(users).where(eq(users.id, user.userId));
    if (!u || !(await verifyPassword(u.passwordHash, body.currentPassword))) {
      throw unprocessable('Das aktuelle Passwort ist falsch.', 'wrong-password');
    }
    await db
      .update(users)
      .set({ passwordHash: await hashPassword(body.newPassword) })
      .where(eq(users.id, u.id));
    await db.update(refreshTokens).set({ revokedAt: new Date() }).where(eq(refreshTokens.userId, u.id));
    await issueSession(res, user);
    await audit(db, user, 'auth.password_changed', 'user', u.id, {}, req);
    return { ok: true };
  },
});

route(meRouter, '/me', {
  method: 'get',
  path: '/data-export',
  tag: 'me',
  summary: 'DSGVO Art. 15 – Auskunft über eigene Daten (JSON)',
  access: { kind: 'user' },
  handler: async ({ user }) => {
    const [u] = await db.select().from(users).where(eq(users.id, user.userId));
    if (!u) throw notFound('Konto');
    const { passwordHash: _ph, ...profile } = u;
    const [myOrders, myNotifications, myApprovals, myVisitNotes, myAudit] = await Promise.all([
      db
        .select({
          orderNumber: orders.orderNumber,
          status: orders.status,
          grossCents: orders.grossCents,
          createdAt: orders.createdAt,
        })
        .from(orders)
        .where(eq(orders.placedById, u.id)),
      db.select().from(notifications).where(eq(notifications.userId, u.id)),
      db.select().from(approvalRequests).where(eq(approvalRequests.decidedById, u.id)),
      db.select().from(visitNotes).where(eq(visitNotes.repId, u.id)),
      db
        .select({ action: auditEvents.action, createdAt: auditEvents.createdAt })
        .from(auditEvents)
        .where(eq(auditEvents.actorId, u.id))
        .orderBy(desc(auditEvents.createdAt))
        .limit(500),
    ]);
    return {
      generatedAt: new Date().toISOString(),
      profile,
      orders: myOrders,
      notifications: myNotifications,
      approvalDecisions: myApprovals,
      visitNotes: myVisitNotes,
      activity: myAudit,
    };
  },
});

route(meRouter, '/me', {
  method: 'post',
  path: '/erase',
  tag: 'me',
  summary: 'DSGVO Art. 17 – eigenes Konto löschen (Pseudonymisierung, Belege bleiben nach HGB/AO erhalten)',
  access: { kind: 'user' },
  body: z.object({ password: z.string().min(1), confirm: z.literal('LÖSCHEN') }),
  handler: async ({ user, body, req, res }) => {
    const [u] = await db.select().from(users).where(eq(users.id, user.userId));
    if (!u || !(await verifyPassword(u.passwordHash, body.password)))
      throw unprocessable('Passwort ist falsch.', 'wrong-password');
    if (user.companyId && user.roles.includes('customer_admin')) {
      const admins = await db
        .select({ id: companyUsers.userId })
        .from(companyUsers)
        .innerJoin(users, eq(users.id, companyUsers.userId))
        .where(
          and(
            eq(companyUsers.companyId, user.companyId),
            eq(companyUsers.role, 'admin'),
            isNull(users.deletedAt),
          ),
        );
      if (admins.length <= 1)
        throw conflict(
          'Sie sind der letzte Kundenadmin. Bitte zuerst eine weitere Person als Admin benennen.',
          'last-admin',
        );
    }
    await anonymizeUser(u.id);
    await audit(db, user, 'gdpr.erased', 'user', u.id, {}, req);
    clearAuthCookies(res);
    return { ok: true };
  },
});

export async function anonymizeUser(userId: string) {
  await db
    .update(users)
    .set({
      email: `geloescht-${userId}@invalid.local`,
      firstName: 'Gelöschte',
      lastName: 'Person',
      phone: null,
      isActive: false,
      deletedAt: new Date(),
      passwordHash: await hashPassword(randomToken()),
    })
    .where(eq(users.id, userId));
  await db.update(refreshTokens).set({ revokedAt: new Date() }).where(eq(refreshTokens.userId, userId));
  await db.delete(notifications).where(eq(notifications.userId, userId));
}

route(meRouter, '/me', {
  method: 'get',
  path: '/notifications',
  tag: 'me',
  summary: 'Benachrichtigungen',
  access: { kind: 'user' },
  query: z.object({ unread: z.coerce.boolean().optional() }),
  handler: async ({ user, query }) => {
    const rows = await db
      .select()
      .from(notifications)
      .where(
        and(eq(notifications.userId, user.userId), query.unread ? isNull(notifications.readAt) : undefined),
      )
      .orderBy(desc(notifications.createdAt))
      .limit(50);
    const [{ count } = { count: 0 }] = await db
      .select({ count: sql<number>`count(*)` })
      .from(notifications)
      .where(and(eq(notifications.userId, user.userId), isNull(notifications.readAt)));
    return { items: rows, unread: Number(count) };
  },
});

route(meRouter, '/me', {
  method: 'post',
  path: '/notifications/read-all',
  tag: 'me',
  summary: 'Alle Benachrichtigungen als gelesen markieren',
  access: { kind: 'user' },
  allowDemo: true,
  handler: async ({ user }) => {
    if (user.isDemo) return { ok: true };
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.userId, user.userId), isNull(notifications.readAt)));
    return { ok: true };
  },
});

route(meRouter, '/me', {
  method: 'post',
  path: '/notifications/:id/read',
  tag: 'me',
  summary: 'Benachrichtigung als gelesen markieren',
  access: { kind: 'user' },
  allowDemo: true,
  params: z.object({ id: z.string().uuid() }),
  handler: async ({ user, params }) => {
    if (user.isDemo) return { ok: true };
    const r = await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.id, params.id), eq(notifications.userId, user.userId)))
      .returning({ id: notifications.id });
    if (r.length === 0) throw notFound('Benachrichtigung');
    return { ok: true };
  },
});
