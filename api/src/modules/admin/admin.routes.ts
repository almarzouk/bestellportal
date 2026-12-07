import { and, asc, desc, eq, gte, ilike, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import {
  auditEvents,
  carts,
  companies,
  companyUsers,
  orderItems,
  orders,
  paymentTerms,
  refreshTokens,
  salesRepAssignments,
  staffRoles,
  users,
} from '../../db/schema/index.js';
import { audit } from '../../lib/audit.js';
import { hashPassword, randomToken, sha256 } from '../../lib/auth.js';
import { idParam, route } from '../../lib/http.js';
import { offset, pageQuery, paged } from '../../lib/pagination.js';
import { conflict, notFound, unprocessable } from '../../lib/problem.js';
import { outerId } from '../../db/sql.js';

export const adminRouter = Router();
const ADMIN = { kind: 'staff', roles: ['admin'] } as const;
const INSIDE = { kind: 'staff', roles: ['admin', 'inside_sales'] } as const;
const STAFF_ROLE = z.enum(['inside_sales', 'field_sales', 'admin']);

// ---------------------------------------------------------------- Mitarbeitende

route(adminRouter, '/admin/users', {
  method: 'get',
  path: '/',
  tag: 'admin',
  summary: 'Interne Benutzer mit Rollen',
  access: INSIDE,
  query: pageQuery.extend({ role: STAFF_ROLE.optional() }),
  handler: async ({ db, query }) => {
    const where: SQL[] = [eq(users.kind, 'staff'), isNull(users.deletedAt)];
    if (query.role) {
      where.push(
        inArray(
          users.id,
          db.select({ id: staffRoles.userId }).from(staffRoles).where(eq(staffRoles.role, query.role)),
        ),
      );
    }
    if (query.q)
      where.push(or(ilike(users.email, '%' + query.q + '%'), ilike(users.lastName, '%' + query.q + '%'))!);
    const cond = and(...where);
    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)` })
      .from(users)
      .where(cond);
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        phone: users.phone,
        isActive: users.isActive,
        isDemo: users.isDemo,
        lastLoginAt: users.lastLoginAt,
        roles: sql<
          string[]
        >`coalesce((select array_agg(r.role::text order by r.role) from staff_roles r where r.user_id = ${outerId(users)}), '{}'::text[])`,
        customerCount: sql<number>`(select count(*) from sales_rep_assignments s where s.user_id = ${outerId(users)})`,
      })
      .from(users)
      .where(cond)
      .orderBy(asc(users.lastName))
      .limit(query.pageSize)
      .offset(offset(query));
    return paged(rows, Number(total), query);
  },
});

route(adminRouter, '/admin/users', {
  method: 'post',
  path: '/',
  tag: 'admin',
  summary: 'Mitarbeitende anlegen (Einladungslink)',
  access: ADMIN,
  status: 201,
  body: z.object({
    email: z.string().trim().email().max(200),
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    phone: z.string().max(40).optional(),
    roles: z.array(STAFF_ROLE).min(1).max(3),
  }),
  handler: async ({ db, user, body, req }) => {
    const [dup] = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.email}) = lower(${body.email})`);
    if (dup) throw conflict('E-Mail-Adresse ist bereits vergeben.', 'email-taken');
    const token = randomToken();
    const u = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(users)
        .values({
          email: body.email,
          firstName: body.firstName,
          lastName: body.lastName,
          phone: body.phone,
          kind: 'staff',
          passwordHash: await hashPassword(randomToken()),
          inviteTokenHash: sha256(token),
          inviteExpiresAt: new Date(Date.now() + 7 * 86400_000),
        })
        .returning();
      await tx
        .insert(staffRoles)
        .values([...new Set(body.roles)].map((role) => ({ userId: created!.id, role })));
      await audit(
        tx,
        user,
        'staff.created',
        'user',
        created!.id,
        { email: body.email, roles: body.roles },
        req,
      );
      return created!;
    });
    return { id: u.id, inviteUrl: '/einladung?token=' + token };
  },
});

route(adminRouter, '/admin/users', {
  method: 'patch',
  path: '/:id',
  tag: 'admin',
  summary: 'Rollen ändern, sperren/entsperren',
  access: ADMIN,
  params: idParam,
  body: z.object({ roles: z.array(STAFF_ROLE).min(1).max(3).optional(), isActive: z.boolean().optional() }),
  handler: async ({ db, user, params, body, req }) => {
    if (
      params.id === user.userId &&
      (body.isActive === false || (body.roles && !body.roles.includes('admin')))
    ) {
      throw unprocessable(
        'Sie können sich nicht selbst sperren oder die Admin-Rolle entziehen.',
        'self-demotion',
      );
    }
    return db.transaction(async (tx) => {
      const [u] = await tx
        .select()
        .from(users)
        .where(and(eq(users.id, params.id), eq(users.kind, 'staff')));
      if (!u) throw notFound('Benutzer');
      if (body.roles) {
        await tx.delete(staffRoles).where(eq(staffRoles.userId, u.id));
        await tx.insert(staffRoles).values([...new Set(body.roles)].map((role) => ({ userId: u.id, role })));
        if (!body.roles.includes('field_sales'))
          await tx.delete(salesRepAssignments).where(eq(salesRepAssignments.userId, u.id));
      }
      if (body.isActive !== undefined) {
        await tx.update(users).set({ isActive: body.isActive }).where(eq(users.id, u.id));
        if (!body.isActive)
          await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(eq(refreshTokens.userId, u.id));
      }
      await audit(tx, user, 'staff.updated', 'user', u.id, body, req);
      return { ok: true };
    });
  },
});

// ---------------------------------------------------------------- Zahlungsbedingungen

route(adminRouter, '/admin/payment-terms', {
  method: 'get',
  path: '/',
  tag: 'admin',
  summary: 'Zahlungsbedingungen',
  access: { kind: 'staff' },
  handler: async ({ db }) => db.select().from(paymentTerms).orderBy(asc(paymentTerms.netDays)),
});

route(adminRouter, '/admin/payment-terms', {
  method: 'post',
  path: '/',
  tag: 'admin',
  summary: 'Zahlungsbedingung anlegen',
  access: ADMIN,
  status: 201,
  body: z.object({
    code: z
      .string()
      .trim()
      .regex(/^[A-Z0-9_-]{2,20}$/),
    label: z.string().trim().min(3).max(120),
    netDays: z.number().int().min(0).max(120),
    discountPercent: z.number().int().min(0).max(10).default(0),
    discountDays: z.number().int().min(0).max(60).default(0),
  }),
  handler: async ({ db, body }) => {
    const [dup] = await db.select().from(paymentTerms).where(eq(paymentTerms.code, body.code));
    if (dup) throw conflict('Code bereits vergeben.', 'duplicate-code');
    const [t] = await db.insert(paymentTerms).values(body).returning();
    return t;
  },
});

// ---------------------------------------------------------------- Prüfprotokoll

route(adminRouter, '/admin/audit', {
  method: 'get',
  path: '/',
  tag: 'admin',
  summary: 'Prüfprotokoll (Audit-Log)',
  access: ADMIN,
  query: pageQuery.extend({
    action: z.string().max(60).optional(),
    entityType: z.string().max(40).optional(),
    entityId: z.string().max(60).optional(),
  }),
  handler: async ({ db, query }) => {
    const cond = and(
      query.action ? ilike(auditEvents.action, query.action + '%') : undefined,
      query.entityType ? eq(auditEvents.entityType, query.entityType) : undefined,
      query.entityId ? eq(auditEvents.entityId, query.entityId) : undefined,
      query.q
        ? or(
            ilike(auditEvents.actorLabel, '%' + query.q + '%'),
            ilike(auditEvents.action, '%' + query.q + '%'),
          )
        : undefined,
    );
    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)` })
      .from(auditEvents)
      .where(cond);
    const rows = await db
      .select({ e: auditEvents, companyName: companies.name })
      .from(auditEvents)
      .leftJoin(companies, eq(companies.id, auditEvents.companyId))
      .where(cond)
      .orderBy(desc(auditEvents.createdAt))
      .limit(query.pageSize)
      .offset(offset(query));
    return paged(
      rows.map((r) => ({ ...r.e, companyName: r.companyName })),
      Number(total),
      query,
    );
  },
});

// ---------------------------------------------------------------- Berichte

export const reportsRouter = Router();
const R = '/reports';
const period = z.object({ months: z.coerce.number().int().min(1).max(24).default(12) });

route(reportsRouter, R, {
  method: 'get',
  path: '/dashboard',
  tag: 'reports',
  summary: 'Kennzahlen für das interne Dashboard',
  access: INSIDE,
  handler: async ({ db }) => {
    const [k] = await db
      .select({
        revenueMonth: sql<number>`coalesce(sum(${orders.netCents}) filter (where date_trunc('month', ${orders.createdAt}) = date_trunc('month', now())), 0)`,
        revenuePrevMonth: sql<number>`coalesce(sum(${orders.netCents}) filter (where date_trunc('month', ${orders.createdAt}) = date_trunc('month', now() - interval '1 month')), 0)`,
        ordersToday: sql<number>`count(*) filter (where ${orders.createdAt} >= date_trunc('day', now()))`,
        openOrders: sql<number>`count(*) filter (where ${orders.status} in ('submitted','confirmed','partially_shipped'))`,
        creditHold: sql<number>`count(*) filter (where ${orders.status} = 'credit_hold')`,
        awaitingPrepayment: sql<number>`count(*) filter (where ${orders.status} = 'awaiting_prepayment')`,
        avgOrder: sql<number>`coalesce(avg(${orders.netCents}) filter (where ${orders.createdAt} > now() - interval '90 days'), 0)`,
      })
      .from(orders)
      .where(sql`${orders.status} not in ('rejected','cancelled')`);
    const [extra] = await db
      .execute<{
        pending_customers: number;
        open_returns: number;
        open_quote_requests: number;
        overdue_cents: number;
        backorders: number;
      }>(
        sql`
      select
        (select count(*) from companies where status = 'pending')::int as pending_customers,
        (select count(*) from return_requests where status = 'requested')::int as open_returns,
        (select count(*) from quote_requests where status = 'open')::int as open_quote_requests,
        (select coalesce(sum(gross_cents),0) from invoices where status = 'open' and due_date < current_date)::bigint as overdue_cents,
        (select count(*) from backorders where status = 'open')::int as backorders`,
      )
      .then((r) => r.rows);
    const daily = await db.execute<{ day: string; net: number; n: number }>(sql`
      select to_char(d, 'YYYY-MM-DD') as day,
             coalesce(sum(o.net_cents), 0)::bigint as net, count(o.id)::int as n
      from generate_series(current_date - 29, current_date, interval '1 day') d
      left join orders o on (o.created_at at time zone 'Europe/Berlin')::date = d::date and o.status not in ('rejected','cancelled')
      group by d order by d`);
    return {
      revenueMonthCents: Number(k?.revenueMonth ?? 0),
      revenuePrevMonthCents: Number(k?.revenuePrevMonth ?? 0),
      ordersToday: Number(k?.ordersToday ?? 0),
      openOrders: Number(k?.openOrders ?? 0),
      creditHold: Number(k?.creditHold ?? 0),
      awaitingPrepayment: Number(k?.awaitingPrepayment ?? 0),
      avgOrderCents: Math.round(Number(k?.avgOrder ?? 0)),
      pendingCustomers: Number(extra?.pending_customers ?? 0),
      openReturns: Number(extra?.open_returns ?? 0),
      openQuoteRequests: Number(extra?.open_quote_requests ?? 0),
      overdueCents: Number(extra?.overdue_cents ?? 0),
      openBackorders: Number(extra?.backorders ?? 0),
      daily: daily.rows.map((r) => ({ day: r.day, netCents: Number(r.net), orders: Number(r.n) })),
    };
  },
});

route(reportsRouter, R, {
  method: 'get',
  path: '/sales-by-customer',
  tag: 'reports',
  summary: 'Umsatz je Kunde',
  access: INSIDE,
  query: period.extend({ limit: z.coerce.number().int().min(1).max(200).default(25) }),
  handler: async ({ db, query }) =>
    db
      .select({
        companyId: companies.id,
        customerNumber: companies.customerNumber,
        name: companies.name,
        orders: sql<number>`count(${orders.id})::int`,
        netCents: sql<number>`coalesce(sum(${orders.netCents}),0)::bigint`,
        avgOrderCents: sql<number>`coalesce(avg(${orders.netCents}),0)::bigint`,
        lastOrderAt: sql<string>`max(${orders.createdAt})`,
      })
      .from(orders)
      .innerJoin(companies, eq(companies.id, orders.companyId))
      .where(
        and(
          sql`${orders.status} not in ('rejected','cancelled')`,
          gte(orders.createdAt, sql`now() - make_interval(months => ${query.months})`),
        ),
      )
      .groupBy(companies.id)
      .orderBy(desc(sql`sum(${orders.netCents})`))
      .limit(query.limit),
});

route(reportsRouter, R, {
  method: 'get',
  path: '/sales-by-product',
  tag: 'reports',
  summary: 'Umsatz und Menge je Artikel',
  access: INSIDE,
  query: period.extend({ limit: z.coerce.number().int().min(1).max(200).default(25) }),
  handler: async ({ db, query }) =>
    db
      .select({
        sku: orderItems.sku,
        name: sql<string>`min(${orderItems.name})`,
        quantity: sql<number>`sum(${orderItems.quantity})::int`,
        netCents: sql<number>`sum(${orderItems.lineNetCents})::bigint`,
        customers: sql<number>`count(distinct ${orders.companyId})::int`,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(
        and(
          sql`${orders.status} not in ('rejected','cancelled')`,
          gte(orders.createdAt, sql`now() - make_interval(months => ${query.months})`),
        ),
      )
      .groupBy(orderItems.sku)
      .orderBy(desc(sql`sum(${orderItems.lineNetCents})`))
      .limit(query.limit),
});

route(reportsRouter, R, {
  method: 'get',
  path: '/sales-by-month',
  tag: 'reports',
  summary: 'Umsatz je Monat (netto) mit Anteil Außendienst',
  access: INSIDE,
  query: period,
  handler: async ({ db, query }) => {
    const r = await db.execute<{ month: string; net: number; rep_net: number; n: number }>(sql`
      select to_char(date_trunc('month', created_at at time zone 'Europe/Berlin'), 'YYYY-MM') as month,
             coalesce(sum(net_cents),0)::bigint as net,
             coalesce(sum(net_cents) filter (where placed_by_rep_id is not null),0)::bigint as rep_net,
             count(*)::int as n
      from orders
      where status not in ('rejected','cancelled') and created_at > date_trunc('month', now()) - make_interval(months => ${query.months - 1})
      group by 1 order by 1`);
    return r.rows.map((x) => ({
      month: x.month,
      netCents: Number(x.net),
      repNetCents: Number(x.rep_net),
      orders: Number(x.n),
    }));
  },
});

route(reportsRouter, R, {
  method: 'get',
  path: '/rep-performance',
  tag: 'reports',
  summary: 'Außendienst: Kunden, Umsatz, eigene Erfassungen, Besuche',
  access: INSIDE,
  query: period,
  handler: async ({ db, query }) => {
    const r = await db.execute<{
      id: string;
      name: string;
      customers: number;
      net: number;
      rep_orders: number;
      visits: number;
    }>(sql`
      select u.id, u.first_name || ' ' || u.last_name as name,
        (select count(*) from sales_rep_assignments s where s.user_id = u.id)::int as customers,
        (select coalesce(sum(o.net_cents),0) from orders o join sales_rep_assignments s on s.company_id = o.company_id and s.user_id = u.id
           where o.status not in ('rejected','cancelled') and o.created_at > now() - make_interval(months => ${query.months}))::bigint as net,
        (select count(*) from orders o where o.placed_by_rep_id = u.id and o.created_at > now() - make_interval(months => ${query.months}))::int as rep_orders,
        (select count(*) from visit_notes v where v.rep_id = u.id and v.visited_at > now() - make_interval(months => ${query.months}))::int as visits
      from users u join staff_roles r on r.user_id = u.id and r.role = 'field_sales'
      where u.is_active order by net desc`);
    return r.rows.map((x) => ({
      id: x.id,
      name: x.name,
      customers: Number(x.customers),
      netCents: Number(x.net),
      repOrders: Number(x.rep_orders),
      visits: Number(x.visits),
    }));
  },
});

route(reportsRouter, R, {
  method: 'get',
  path: '/abandoned-carts',
  tag: 'reports',
  summary: 'Verlassene Warenkörbe (älter als 2 Tage, nicht leer)',
  access: INSIDE,
  handler: async ({ db }) => {
    const rows = await db
      .select({
        cartId: carts.id,
        updatedAt: carts.updatedAt,
        reminderSentAt: carts.reminderSentAt,
        companyName: companies.name,
        userName: sql<string>`${users.firstName} || ' ' || ${users.lastName}`,
        email: users.email,
        items: sql<number>`(select count(*) from cart_items i where i.cart_id = ${outerId(carts)})::int`,
        valueCents: sql<number>`(select coalesce(sum(i.quantity * coalesce(pli.price_cents,0)),0) from cart_items i
           left join price_list_items pli on pli.variant_id = i.variant_id and pli.price_list_id = ${companies.priceListId}
           where i.cart_id = ${carts.id})::bigint`,
      })
      .from(carts)
      .innerJoin(companies, eq(companies.id, carts.companyId))
      .innerJoin(users, eq(users.id, carts.userId))
      .innerJoin(companyUsers, eq(companyUsers.userId, carts.userId))
      .where(
        and(
          sql`${carts.updatedAt} < now() - interval '2 days'`,
          sql`exists (select 1 from cart_items i where i.cart_id = ${outerId(carts)})`,
        ),
      )
      .orderBy(desc(carts.updatedAt))
      .limit(100);
    return rows.map((r) => ({ ...r, valueCents: Number(r.valueCents) }));
  },
});

route(reportsRouter, R, {
  method: 'get',
  path: '/export/orders.csv',
  tag: 'reports',
  summary: 'Bestellungen als CSV (Semikolon, UTF-8 mit BOM für Excel)',
  access: INSIDE,
  query: period,
  raw: true,
  handler: async ({ db, query, res }) => {
    const rows = await db
      .select({
        orderNumber: orders.orderNumber,
        createdAt: orders.createdAt,
        status: orders.status,
        customerNumber: companies.customerNumber,
        company: companies.name,
        net: orders.netCents,
        gross: orders.grossCents,
        reference: orders.customerReference,
      })
      .from(orders)
      .innerJoin(companies, eq(companies.id, orders.companyId))
      .where(gte(orders.createdAt, sql`now() - make_interval(months => ${query.months})`))
      .orderBy(desc(orders.createdAt));
    const esc = (v: unknown) => {
      const s = v == null ? '' : String(v);
      // CSV-Injection verhindern (Formeln in Excel)
      const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
      return /[;"\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
    };
    const eur = (c: number) => (c / 100).toFixed(2).replace('.', ',');
    const lines = [
      'Bestellnummer;Datum;Status;Kundennummer;Kunde;Netto;Brutto;Referenz',
      ...rows.map((r) =>
        [
          r.orderNumber,
          r.createdAt.toISOString().slice(0, 10),
          r.status,
          r.customerNumber,
          r.company,
          eur(r.net),
          eur(r.gross),
          r.reference,
        ]
          .map(esc)
          .join(';'),
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="bestellungen.csv"');
    res.send('﻿' + lines.join('\r\n'));
  },
});
