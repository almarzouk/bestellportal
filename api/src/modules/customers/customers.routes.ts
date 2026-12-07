import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import {
  addresses,
  companies,
  companyUsers,
  costCenters,
  creditAccounts,
  orders,
  paymentTerms,
  priceLists,
  quotes,
  salesRepAssignments,
  staffRoles,
  users,
  visitNotes,
} from '../../db/schema/index.js';
import { audit } from '../../lib/audit.js';
import { hasRole } from '../../lib/auth.js';
import { berlinDate } from '../../lib/dates.js';
import { idParam, route } from '../../lib/http.js';
import { offset, pageQuery, paged } from '../../lib/pagination.js';
import { conflict, notFound, unprocessable } from '../../lib/problem.js';
import { assertCompanyAccess } from '../../services/access.service.js';
import { notify } from '../../services/notify.service.js';
import { outerId } from '../../db/sql.js';

export const customersRouter = Router();
const B = '/customers';
const STAFF = { kind: 'staff' } as const;
const INSIDE = { kind: 'staff', roles: ['inside_sales', 'admin'] } as const;

route(customersRouter, B, {
  method: 'get',
  path: '/',
  tag: 'customers',
  summary: 'Kundenliste (Außendienst: nur zugeordnete Kunden)',
  access: STAFF,
  query: pageQuery.extend({
    status: z.enum(['pending', 'active', 'blocked']).optional(),
    repId: z.string().uuid().optional(),
    nearLimit: z.coerce.boolean().optional(),
  }),
  handler: async ({ db, user, query }) => {
    const where: SQL[] = [];
    if (!hasRole(user, 'admin', 'inside_sales')) {
      where.push(
        inArray(
          companies.id,
          db
            .select({ id: salesRepAssignments.companyId })
            .from(salesRepAssignments)
            .where(eq(salesRepAssignments.userId, user.userId)),
        ),
      );
    }
    if (query.status) where.push(eq(companies.status, query.status));
    if (query.repId) {
      where.push(
        inArray(
          companies.id,
          db
            .select({ id: salesRepAssignments.companyId })
            .from(salesRepAssignments)
            .where(eq(salesRepAssignments.userId, query.repId)),
        ),
      );
    }
    if (query.q) {
      where.push(
        or(
          ilike(companies.name, '%' + query.q + '%'),
          ilike(companies.customerNumber, '%' + query.q + '%'),
          ilike(companies.vatId, '%' + query.q + '%'),
        )!,
      );
    }
    if (query.nearLimit) where.push(sql`${creditAccounts.usedCents} >= ${creditAccounts.limitCents} * 0.85`);
    const cond = where.length ? and(...where) : undefined;
    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)` })
      .from(companies)
      .leftJoin(creditAccounts, eq(creditAccounts.companyId, companies.id))
      .where(cond);
    const rows = await db
      .select({
        id: companies.id,
        customerNumber: companies.customerNumber,
        name: companies.name,
        industry: companies.industry,
        status: companies.status,
        createdAt: companies.createdAt,
        priceList: priceLists.name,
        limitCents: creditAccounts.limitCents,
        usedCents: creditAccounts.usedCents,
        city: sql<
          string | null
        >`(select a.city from addresses a where a.company_id = ${outerId(companies)} and a.type = 'billing' order by a.is_default desc limit 1)`,
        rep: sql<
          string | null
        >`(select u.first_name || ' ' || u.last_name from sales_rep_assignments s join users u on u.id = s.user_id where s.company_id = ${outerId(companies)} limit 1)`,
        revenue12mCents: sql<number>`(select coalesce(sum(o.net_cents),0) from orders o where o.company_id = ${outerId(companies)} and o.status not in ('rejected','cancelled') and o.created_at > now() - interval '12 months')`,
        lastOrderAt: sql<
          string | null
        >`(select max(o.created_at) from orders o where o.company_id = ${outerId(companies)})`,
      })
      .from(companies)
      .leftJoin(priceLists, eq(priceLists.id, companies.priceListId))
      .leftJoin(creditAccounts, eq(creditAccounts.companyId, companies.id))
      .where(cond)
      .orderBy(query.sort === 'revenue' ? desc(sql`revenue12m_cents`) : asc(companies.name))
      .limit(query.pageSize)
      .offset(offset(query));
    return paged(rows, Number(total), query);
  },
});

route(customersRouter, B, {
  method: 'get',
  path: '/:id',
  tag: 'customers',
  summary: 'Kundenakte: Stammdaten, Kontakte, Adressen, Kredit, Umsatz, letzte Bestellungen, Besuche',
  access: STAFF,
  params: idParam,
  handler: async ({ db, user, params }) => {
    await assertCompanyAccess(db, user, params.id);
    const [c] = await db
      .select({ company: companies, credit: creditAccounts, priceList: priceLists, term: paymentTerms })
      .from(companies)
      .leftJoin(creditAccounts, eq(creditAccounts.companyId, companies.id))
      .leftJoin(priceLists, eq(priceLists.id, companies.priceListId))
      .leftJoin(paymentTerms, eq(paymentTerms.id, companies.paymentTermId))
      .where(eq(companies.id, params.id));
    if (!c) throw notFound('Kunde');
    const [contacts, addrs, ccs, recent, reps, visits, openQuotes, monthly] = await Promise.all([
      db
        .select({
          id: users.id,
          name: sql<string>`${users.firstName} || ' ' || ${users.lastName}`,
          email: users.email,
          phone: users.phone,
          role: companyUsers.role,
          jobTitle: companyUsers.jobTitle,
          isActive: users.isActive,
          lastLoginAt: users.lastLoginAt,
        })
        .from(companyUsers)
        .innerJoin(users, eq(users.id, companyUsers.userId))
        .where(and(eq(companyUsers.companyId, params.id), isNull(users.deletedAt)))
        .orderBy(asc(users.lastName)),
      db.select().from(addresses).where(eq(addresses.companyId, params.id)),
      db.select().from(costCenters).where(eq(costCenters.companyId, params.id)),
      db
        .select({
          id: orders.id,
          orderNumber: orders.orderNumber,
          status: orders.status,
          netCents: orders.netCents,
          createdAt: orders.createdAt,
        })
        .from(orders)
        .where(eq(orders.companyId, params.id))
        .orderBy(desc(orders.createdAt))
        .limit(10),
      db
        .select({
          id: users.id,
          name: sql<string>`${users.firstName} || ' ' || ${users.lastName}`,
          since: salesRepAssignments.since,
        })
        .from(salesRepAssignments)
        .innerJoin(users, eq(users.id, salesRepAssignments.userId))
        .where(eq(salesRepAssignments.companyId, params.id)),
      db
        .select({ v: visitNotes, rep: sql<string>`${users.firstName} || ' ' || ${users.lastName}` })
        .from(visitNotes)
        .innerJoin(users, eq(users.id, visitNotes.repId))
        .where(eq(visitNotes.companyId, params.id))
        .orderBy(desc(visitNotes.visitedAt))
        .limit(10),
      db
        .select({
          id: quotes.id,
          quoteNumber: quotes.quoteNumber,
          netCents: quotes.netCents,
          validUntil: quotes.validUntil,
        })
        .from(quotes)
        .where(and(eq(quotes.companyId, params.id), eq(quotes.status, 'sent'))),
      db.execute<{ month: string; net: number }>(sql`
        select to_char(date_trunc('month', created_at at time zone 'Europe/Berlin'), 'YYYY-MM') as month,
               coalesce(sum(net_cents), 0)::int as net
        from orders where company_id = ${params.id} and status not in ('rejected','cancelled')
          and created_at > now() - interval '12 months'
        group by 1 order by 1`),
    ]);
    return {
      ...c.company,
      credit: c.credit,
      priceList: c.priceList,
      paymentTerm: c.term,
      contacts,
      addresses: addrs,
      costCenters: ccs,
      recentOrders: recent,
      reps,
      visits: visits.map((v) => ({ ...v.v, repName: v.rep })),
      openQuotes,
      monthlyRevenue: monthly.rows.map((r) => ({ month: r.month, netCents: Number(r.net) })),
    };
  },
});

route(customersRouter, B, {
  method: 'patch',
  path: '/:id',
  tag: 'customers',
  summary: 'Konditionen ändern: Preisliste, Zahlungsbedingung, Kreditrahmen, Notizen',
  access: INSIDE,
  params: idParam,
  body: z.object({
    priceListId: z.string().uuid().nullable().optional(),
    paymentTermId: z.string().uuid().nullable().optional(),
    creditLimitCents: z.number().int().min(0).max(100_000_000_00).optional(),
    industry: z.string().max(80).nullable().optional(),
    notes: z.string().max(4000).nullable().optional(),
  }),
  handler: async ({ db, user, params, body, req }) =>
    db.transaction(async (tx) => {
      const [c] = await tx.select().from(companies).where(eq(companies.id, params.id));
      if (!c) throw notFound('Kunde');
      const { creditLimitCents, ...patch } = body;
      if (Object.keys(patch).length) await tx.update(companies).set(patch).where(eq(companies.id, c.id));
      if (creditLimitCents !== undefined) {
        await tx
          .insert(creditAccounts)
          .values({ companyId: c.id, limitCents: creditLimitCents })
          .onConflictDoUpdate({
            target: creditAccounts.companyId,
            set: { limitCents: creditLimitCents, updatedAt: new Date() },
          });
      }
      await audit(tx, user, 'customer.updated', 'company', c.id, { ...body, companyId: c.id }, req);
      return { ok: true };
    }),
});

route(customersRouter, B, {
  method: 'post',
  path: '/:id/activate',
  tag: 'customers',
  summary: 'Registrierten Geschäftskunden nach Prüfung freischalten',
  access: INSIDE,
  params: idParam,
  body: z.object({
    priceListId: z.string().uuid(),
    paymentTermId: z.string().uuid(),
    creditLimitCents: z.number().int().min(0),
    repId: z.string().uuid().optional(),
  }),
  handler: async ({ db, user, params, body, req }) =>
    db.transaction(async (tx) => {
      const [c] = await tx.select().from(companies).where(eq(companies.id, params.id)).for('update');
      if (!c) throw notFound('Kunde');
      if (c.status === 'active') throw conflict('Kunde ist bereits freigeschaltet.', 'already-active');
      await tx
        .update(companies)
        .set({
          status: 'active',
          activatedAt: new Date(),
          priceListId: body.priceListId,
          paymentTermId: body.paymentTermId,
        })
        .where(eq(companies.id, c.id));
      await tx
        .insert(creditAccounts)
        .values({ companyId: c.id, limitCents: body.creditLimitCents })
        .onConflictDoUpdate({ target: creditAccounts.companyId, set: { limitCents: body.creditLimitCents } });
      if (body.repId) {
        await tx
          .insert(salesRepAssignments)
          .values({ userId: body.repId, companyId: c.id, since: berlinDate() })
          .onConflictDoNothing();
      }
      const contacts = await tx
        .select({ id: companyUsers.userId })
        .from(companyUsers)
        .where(eq(companyUsers.companyId, c.id));
      await notify(
        tx,
        contacts.map((x) => x.id),
        {
          type: 'company.activated',
          title: 'Ihr Kundenkonto ist freigeschaltet',
          body: 'Sie können jetzt bestellen.',
          link: '/portal',
        },
      );
      await audit(tx, user, 'customer.activated', 'company', c.id, { ...body, companyId: c.id }, req);
      return { ok: true };
    }),
});

route(customersRouter, B, {
  method: 'post',
  path: '/:id/block',
  tag: 'customers',
  summary: 'Kundenkonto sperren oder entsperren',
  access: INSIDE,
  params: idParam,
  body: z.object({ blocked: z.boolean(), reason: z.string().trim().min(3).max(300) }),
  handler: async ({ db, user, params, body, req }) => {
    const [c] = await db.select().from(companies).where(eq(companies.id, params.id));
    if (!c) throw notFound('Kunde');
    if (c.status === 'pending') throw unprocessable('Kunde ist noch nicht freigeschaltet.', 'pending');
    await db
      .update(companies)
      .set({ status: body.blocked ? 'blocked' : 'active' })
      .where(eq(companies.id, c.id));
    await audit(
      db,
      user,
      body.blocked ? 'customer.blocked' : 'customer.unblocked',
      'company',
      c.id,
      { reason: body.reason, companyId: c.id },
      req,
    );
    return { ok: true };
  },
});

route(customersRouter, B, {
  method: 'put',
  path: '/:id/reps',
  tag: 'customers',
  summary: 'Außendienst zuordnen',
  access: INSIDE,
  params: idParam,
  body: z.object({ repIds: z.array(z.string().uuid()).max(5) }),
  handler: async ({ db, user, params, body, req }) =>
    db.transaction(async (tx) => {
      if (body.repIds.length) {
        const reps = await tx
          .select({ id: staffRoles.userId })
          .from(staffRoles)
          .where(and(inArray(staffRoles.userId, body.repIds), eq(staffRoles.role, 'field_sales')));
        if (reps.length !== body.repIds.length)
          throw unprocessable('Nur Außendienst-Mitarbeitende zuordenbar.', 'invalid-rep');
      }
      await tx.delete(salesRepAssignments).where(eq(salesRepAssignments.companyId, params.id));
      if (body.repIds.length) {
        await tx
          .insert(salesRepAssignments)
          .values(body.repIds.map((userId) => ({ userId, companyId: params.id, since: berlinDate() })));
      }
      await audit(
        tx,
        user,
        'customer.reps_assigned',
        'company',
        params.id,
        { ...body, companyId: params.id },
        req,
      );
      return { ok: true };
    }),
});

// ---------------------------------------------------------------- Außendienst

export const repRouter = Router();
const REP = { kind: 'staff', roles: ['field_sales'] } as const;

route(repRouter, '/rep', {
  method: 'get',
  path: '/dashboard',
  tag: 'rep',
  summary: 'Außendienst: Kennzahlen, Wiedervorlagen, offene Angebote',
  access: REP,
  handler: async ({ db, user }) => {
    const mine = db
      .select({ id: salesRepAssignments.companyId })
      .from(salesRepAssignments)
      .where(eq(salesRepAssignments.userId, user.userId));
    const [k] = await db
      .select({
        customers: sql<number>`(select count(*) from sales_rep_assignments where user_id = ${user.userId})`,
        revenueMonth: sql<number>`coalesce(sum(${orders.netCents}) filter (where date_trunc('month', ${orders.createdAt}) = date_trunc('month', now())), 0)`,
        ordersMonth: sql<number>`count(*) filter (where date_trunc('month', ${orders.createdAt}) = date_trunc('month', now()))`,
        repOrdersMonth: sql<number>`count(*) filter (where ${orders.placedByRepId} = ${user.userId} and date_trunc('month', ${orders.createdAt}) = date_trunc('month', now()))`,
      })
      .from(orders)
      .where(and(inArray(orders.companyId, mine), sql`${orders.status} not in ('rejected','cancelled')`));
    const followUps = await db
      .select({
        id: visitNotes.id,
        subject: visitNotes.subject,
        followUpDate: visitNotes.followUpDate,
        companyId: companies.id,
        companyName: companies.name,
      })
      .from(visitNotes)
      .innerJoin(companies, eq(companies.id, visitNotes.companyId))
      .where(
        and(
          eq(visitNotes.repId, user.userId),
          sql`${visitNotes.followUpDate} is not null and ${visitNotes.followUpDate} < now() + interval '14 days'`,
        ),
      )
      .orderBy(asc(visitNotes.followUpDate))
      .limit(10);
    const openQuotes = await db
      .select({
        id: quotes.id,
        quoteNumber: quotes.quoteNumber,
        netCents: quotes.netCents,
        validUntil: quotes.validUntil,
        companyName: companies.name,
      })
      .from(quotes)
      .innerJoin(companies, eq(companies.id, quotes.companyId))
      .where(and(inArray(quotes.companyId, mine), eq(quotes.status, 'sent')))
      .orderBy(asc(quotes.validUntil))
      .limit(10);
    return {
      customers: Number(k?.customers ?? 0),
      revenueMonthCents: Number(k?.revenueMonth ?? 0),
      ordersMonth: Number(k?.ordersMonth ?? 0),
      repOrdersMonth: Number(k?.repOrdersMonth ?? 0),
      followUps,
      openQuotes,
    };
  },
});

route(repRouter, '/rep', {
  method: 'get',
  path: '/visit-notes',
  tag: 'rep',
  summary: 'Besuchsberichte (eigene bzw. eines Kunden)',
  access: STAFF,
  query: pageQuery.extend({ companyId: z.string().uuid().optional() }),
  handler: async ({ db, user, query }) => {
    if (query.companyId) await assertCompanyAccess(db, user, query.companyId);
    const cond = and(
      query.companyId ? eq(visitNotes.companyId, query.companyId) : undefined,
      !hasRole(user, 'admin', 'inside_sales') ? eq(visitNotes.repId, user.userId) : undefined,
    );
    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)` })
      .from(visitNotes)
      .where(cond);
    const rows = await db
      .select({
        v: visitNotes,
        companyName: companies.name,
        repName: sql<string>`${users.firstName} || ' ' || ${users.lastName}`,
      })
      .from(visitNotes)
      .innerJoin(companies, eq(companies.id, visitNotes.companyId))
      .innerJoin(users, eq(users.id, visitNotes.repId))
      .where(cond)
      .orderBy(desc(visitNotes.visitedAt))
      .limit(query.pageSize)
      .offset(offset(query));
    return paged(
      rows.map((r) => ({ ...r.v, companyName: r.companyName, repName: r.repName })),
      Number(total),
      query,
    );
  },
});

const visitBody = z.object({
  companyId: z.string().uuid(),
  visitedAt: z.coerce.date(),
  subject: z.string().trim().min(3).max(120),
  body: z.string().trim().min(3).max(5000),
  followUpDate: z.coerce.date().nullable().optional(),
});

route(repRouter, '/rep', {
  method: 'post',
  path: '/visit-notes',
  tag: 'rep',
  summary: 'Besuchsbericht anlegen',
  access: REP,
  status: 201,
  body: visitBody,
  handler: async ({ db, user, body }) => {
    await assertCompanyAccess(db, user, body.companyId);
    const [v] = await db
      .insert(visitNotes)
      .values({ ...body, repId: user.userId })
      .returning();
    return v;
  },
});

route(repRouter, '/rep', {
  method: 'patch',
  path: '/visit-notes/:id',
  tag: 'rep',
  summary: 'Eigenen Besuchsbericht ändern',
  access: REP,
  params: idParam,
  body: visitBody.omit({ companyId: true }).partial(),
  handler: async ({ db, user, params, body }) => {
    const [v] = await db
      .update(visitNotes)
      .set(body)
      .where(and(eq(visitNotes.id, params.id), eq(visitNotes.repId, user.userId)))
      .returning();
    if (!v) throw notFound('Besuchsbericht');
    return v;
  },
});

route(repRouter, '/rep', {
  method: 'delete',
  path: '/visit-notes/:id',
  tag: 'rep',
  summary: 'Eigenen Besuchsbericht löschen',
  access: REP,
  params: idParam,
  handler: async ({ db, user, params }) => {
    const r = await db
      .delete(visitNotes)
      .where(and(eq(visitNotes.id, params.id), eq(visitNotes.repId, user.userId)))
      .returning({ id: visitNotes.id });
    if (r.length === 0) throw notFound('Besuchsbericht');
    return undefined;
  },
});
