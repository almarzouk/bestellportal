import { and, desc, eq, inArray, lt, sql, type SQL } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import type { DbOrTx } from '../../db/client.js';
import {
  companies,
  companyUsers,
  productVariants,
  products,
  quoteItems,
  quoteRequestItems,
  quoteRequests,
  quotes,
  salesRepAssignments,
  users,
} from '../../db/schema/index.js';
import { audit } from '../../lib/audit.js';
import { hasRole, type Principal } from '../../lib/auth.js';
import { berlinDate, formatDateDe } from '../../lib/dates.js';
import { idParam, route } from '../../lib/http.js';
import { formatEur } from '../../lib/money.js';
import { nextNumber } from '../../lib/numbers.js';
import { offset, pageQuery, paged } from '../../lib/pagination.js';
import { renderPdf } from '../../lib/pdf.js';
import { conflict, notFound, unprocessable } from '../../lib/problem.js';
import { assertCompanyAccess } from '../../services/access.service.js';
import { notify } from '../../services/notify.service.js';
import { priceVariants } from '../../services/pricing.service.js';
import { emitEvent } from '../../services/webhook.service.js';
import { placeOrder, staffUserIds } from '../orders/order.service.js';
import { outerId } from '../../db/sql.js';

export const quotesRouter = Router();
const STAFF_QUOTES = { kind: 'staff', roles: ['inside_sales', 'field_sales', 'admin'] } as const;

function companyScope(
  user: Principal,
  col: typeof quotes.companyId | typeof quoteRequests.companyId,
  db: DbOrTx,
): SQL | undefined {
  if (user.kind === 'customer') return eq(col, user.companyId!);
  if (hasRole(user, 'admin', 'inside_sales')) return undefined;
  return inArray(
    col,
    db
      .select({ id: salesRepAssignments.companyId })
      .from(salesRepAssignments)
      .where(eq(salesRepAssignments.userId, user.userId)),
  );
}

// ---------------------------------------------------------------- Angebotsanfragen

route(quotesRouter, '/quote-requests', {
  method: 'post',
  path: '/',
  tag: 'quotes',
  summary: 'Angebot für Großmengen anfragen',
  access: { kind: 'customer' },
  status: 201,
  body: z.object({
    message: z.string().trim().max(2000).optional(),
    items: z
      .array(
        z.object({
          variantId: z.string().uuid(),
          quantity: z.number().int().min(1).max(1_000_000),
          targetPriceCents: z.number().int().min(1).nullable().optional(),
        }),
      )
      .min(1)
      .max(50),
  }),
  handler: async ({ db, user, body, req }) =>
    db.transaction(async (tx) => {
      const found = await tx
        .select({ id: productVariants.id })
        .from(productVariants)
        .where(
          inArray(
            productVariants.id,
            body.items.map((i) => i.variantId),
          ),
        );
      if (found.length !== new Set(body.items.map((i) => i.variantId)).size)
        throw unprocessable('Unbekannter Artikel.', 'invalid-item');
      const requestNumber = await nextNumber(tx, 'AA');
      const [qr] = await tx
        .insert(quoteRequests)
        .values({
          requestNumber,
          companyId: user.companyId!,
          requestedById: user.userId,
          message: body.message,
        })
        .returning();
      await tx.insert(quoteRequestItems).values(body.items.map((i) => ({ ...i, quoteRequestId: qr!.id })));
      await audit(tx, user, 'quote_request.created', 'quote_request', qr!.id, { requestNumber }, req);
      await notify(tx, await staffUserIds(tx), {
        type: 'quote_request.created',
        title: 'Angebotsanfrage ' + requestNumber,
        body: body.items.length + ' Position(en)',
        link: '/intern/angebote/anfragen/' + qr!.id,
      });
      return qr;
    }),
});

route(quotesRouter, '/quote-requests', {
  method: 'get',
  path: '/',
  tag: 'quotes',
  summary: 'Angebotsanfragen',
  access: { kind: 'user' },
  query: pageQuery.extend({ status: z.enum(['open', 'answered', 'closed']).optional() }),
  handler: async ({ db, user, query }) => {
    const cond = and(
      companyScope(user, quoteRequests.companyId, db),
      query.status ? eq(quoteRequests.status, query.status) : undefined,
    );
    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)` })
      .from(quoteRequests)
      .where(cond);
    const rows = await db
      .select({
        id: quoteRequests.id,
        requestNumber: quoteRequests.requestNumber,
        status: quoteRequests.status,
        message: quoteRequests.message,
        createdAt: quoteRequests.createdAt,
        companyId: companies.id,
        companyName: companies.name,
        requestedBy: sql<string>`${users.firstName} || ' ' || ${users.lastName}`,
        itemCount: sql<number>`(select count(*) from quote_request_items i where i.quote_request_id = ${outerId(quoteRequests)})`,
      })
      .from(quoteRequests)
      .innerJoin(companies, eq(companies.id, quoteRequests.companyId))
      .innerJoin(users, eq(users.id, quoteRequests.requestedById))
      .where(cond)
      .orderBy(desc(quoteRequests.createdAt))
      .limit(query.pageSize)
      .offset(offset(query));
    return paged(rows, Number(total), query);
  },
});

route(quotesRouter, '/quote-requests', {
  method: 'get',
  path: '/:id',
  tag: 'quotes',
  summary: 'Angebotsanfrage mit Positionen und aktuellem Kundenpreis',
  access: { kind: 'user' },
  params: idParam,
  handler: async ({ db, user, params }) => {
    const [qr] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, params.id));
    if (!qr || (user.kind === 'customer' && qr.companyId !== user.companyId)) throw notFound('Anfrage');
    if (user.kind === 'staff') await assertCompanyAccess(db, user, qr.companyId);
    const items = await db
      .select({
        id: quoteRequestItems.id,
        variantId: quoteRequestItems.variantId,
        quantity: quoteRequestItems.quantity,
        targetPriceCents: quoteRequestItems.targetPriceCents,
        sku: productVariants.sku,
        name: sql<string>`${products.name} || ' – ' || ${productVariants.name}`,
      })
      .from(quoteRequestItems)
      .innerJoin(productVariants, eq(productVariants.id, quoteRequestItems.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(eq(quoteRequestItems.quoteRequestId, qr.id));
    const prices = await priceVariants(
      db,
      qr.companyId,
      items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
    );
    const [c] = await db
      .select({ name: companies.name, customerNumber: companies.customerNumber })
      .from(companies)
      .where(eq(companies.id, qr.companyId));
    const qs = await db
      .select()
      .from(quotes)
      .where(eq(quotes.quoteRequestId, qr.id))
      .orderBy(desc(quotes.createdAt));
    return {
      ...qr,
      company: c,
      quotes: qs,
      items: items.map((i) => ({
        ...i,
        currentUnitPriceCents: prices.get(i.variantId)?.unitPriceCents ?? null,
      })),
    };
  },
});

// ---------------------------------------------------------------- Angebote

route(quotesRouter, '/quotes', {
  method: 'post',
  path: '/',
  tag: 'quotes',
  summary: 'Angebot erstellen (zu einer Anfrage oder frei)',
  access: STAFF_QUOTES,
  status: 201,
  body: z.object({
    companyId: z.string().uuid(),
    quoteRequestId: z.string().uuid().optional(),
    validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    note: z.string().trim().max(2000).optional(),
    items: z
      .array(
        z.object({
          variantId: z.string().uuid(),
          quantity: z.number().int().min(1).max(1_000_000),
          unitPriceCents: z.number().int().min(1).max(100_000_000),
        }),
      )
      .min(1)
      .max(50),
  }),
  handler: async ({ db, user, body, req }) => {
    await assertCompanyAccess(db, user, body.companyId);
    if (body.validUntil <= berlinDate())
      throw unprocessable('Gültigkeit muss in der Zukunft liegen.', 'invalid-valid-until');
    return db.transaction(async (tx) => {
      if (body.quoteRequestId) {
        const [qr] = await tx
          .select()
          .from(quoteRequests)
          .where(eq(quoteRequests.id, body.quoteRequestId))
          .for('update');
        if (!qr || qr.companyId !== body.companyId)
          throw unprocessable('Anfrage passt nicht zum Kunden.', 'invalid-request');
        await tx.update(quoteRequests).set({ status: 'answered' }).where(eq(quoteRequests.id, qr.id));
      }
      const quoteNumber = await nextNumber(tx, 'AN');
      const net = body.items.reduce((s, i) => s + i.quantity * i.unitPriceCents, 0);
      const [q] = await tx
        .insert(quotes)
        .values({
          quoteNumber,
          quoteRequestId: body.quoteRequestId ?? null,
          companyId: body.companyId,
          createdById: user.userId,
          validUntil: body.validUntil,
          note: body.note,
          netCents: net,
        })
        .returning();
      await tx.insert(quoteItems).values(body.items.map((i) => ({ ...i, quoteId: q!.id })));
      const recipients = await tx
        .select({ id: companyUsers.userId })
        .from(companyUsers)
        .where(eq(companyUsers.companyId, body.companyId));
      await notify(
        tx,
        recipients.map((r) => r.id),
        {
          type: 'quote.sent',
          title: 'Neues Angebot ' + quoteNumber,
          body: formatEur(net) + ' netto, gültig bis ' + formatDateDe(body.validUntil),
          link: '/portal/angebote/' + q!.id,
        },
      );
      await audit(tx, user, 'quote.created', 'quote', q!.id, { quoteNumber, companyId: body.companyId }, req);
      return q;
    });
  },
});

route(quotesRouter, '/quotes', {
  method: 'get',
  path: '/',
  tag: 'quotes',
  summary: 'Angebote',
  access: { kind: 'user' },
  query: pageQuery.extend({ status: z.enum(['sent', 'accepted', 'declined', 'expired']).optional() }),
  handler: async ({ db, user, query }) => {
    const cond = and(
      companyScope(user, quotes.companyId, db),
      query.status ? eq(quotes.status, query.status) : undefined,
    );
    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)` })
      .from(quotes)
      .where(cond);
    const rows = await db
      .select({
        id: quotes.id,
        quoteNumber: quotes.quoteNumber,
        status: quotes.status,
        validUntil: quotes.validUntil,
        netCents: quotes.netCents,
        createdAt: quotes.createdAt,
        orderId: quotes.orderId,
        companyId: companies.id,
        companyName: companies.name,
        createdBy: sql<string>`${users.firstName} || ' ' || ${users.lastName}`,
      })
      .from(quotes)
      .innerJoin(companies, eq(companies.id, quotes.companyId))
      .innerJoin(users, eq(users.id, quotes.createdById))
      .where(cond)
      .orderBy(desc(quotes.createdAt))
      .limit(query.pageSize)
      .offset(offset(query));
    return paged(rows, Number(total), query);
  },
});

async function loadQuote(db: DbOrTx, user: Principal, id: string) {
  const [q] = await db.select().from(quotes).where(eq(quotes.id, id));
  if (!q || (user.kind === 'customer' && q.companyId !== user.companyId)) throw notFound('Angebot');
  if (user.kind === 'staff') await assertCompanyAccess(db, user, q.companyId);
  return q;
}

async function quoteLines(db: DbOrTx, quoteId: string) {
  return db
    .select({
      id: quoteItems.id,
      variantId: quoteItems.variantId,
      quantity: quoteItems.quantity,
      unitPriceCents: quoteItems.unitPriceCents,
      sku: productVariants.sku,
      name: sql<string>`${products.name} || ' – ' || ${productVariants.name}`,
      vatRate: products.vatRate,
    })
    .from(quoteItems)
    .innerJoin(productVariants, eq(productVariants.id, quoteItems.variantId))
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(eq(quoteItems.quoteId, quoteId));
}

route(quotesRouter, '/quotes', {
  method: 'get',
  path: '/:id',
  tag: 'quotes',
  summary: 'Angebotsdetail',
  access: { kind: 'user' },
  params: idParam,
  handler: async ({ db, user, params }) => {
    const q = await loadQuote(db, user, params.id);
    const items = await quoteLines(db, q.id);
    const [c] = await db
      .select({ name: companies.name, customerNumber: companies.customerNumber })
      .from(companies)
      .where(eq(companies.id, q.companyId));
    const expired = q.status === 'sent' && q.validUntil < berlinDate();
    return { ...q, status: expired ? 'expired' : q.status, company: c, items };
  },
});

route(quotesRouter, '/quotes', {
  method: 'get',
  path: '/:id/pdf',
  tag: 'documents',
  summary: 'Angebot als PDF',
  access: { kind: 'user' },
  params: idParam,
  raw: true,
  handler: async ({ db, user, params, res }) => {
    const q = await loadQuote(db, user, params.id);
    const items = await quoteLines(db, q.id);
    const [c] = await db.select().from(companies).where(eq(companies.id, q.companyId));
    const pdf = await renderPdf({
      title: 'Angebot',
      number: q.quoteNumber,
      date: q.createdAt.toISOString().slice(0, 10),
      recipient: { recipient: c!.name, street: '', postalCode: '', city: '' },
      meta: [
        ['Kundennummer', c!.customerNumber],
        ['Gültig bis', formatDateDe(q.validUntil)],
      ],
      lines: items,
      footerNote: (q.note ? q.note + '\n\n' : '') + 'Annahme bequem im Kundenportal unter „Angebote“.',
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="' + q.quoteNumber + '.pdf"');
    res.send(pdf);
  },
});

route(quotesRouter, '/quotes', {
  method: 'post',
  path: '/:id/accept',
  tag: 'quotes',
  summary: 'Angebot annehmen – erzeugt Bestellung zum vereinbarten Preis (Idempotency-Key erforderlich)',
  access: { kind: 'customer', roles: ['buyer', 'approver', 'customer_admin'] },
  idempotent: true,
  params: idParam,
  status: 201,
  body: z.object({
    shippingAddressId: z.string().uuid(),
    billingAddressId: z.string().uuid(),
    costCenterId: z.string().uuid().nullable().optional(),
    customerReference: z.string().trim().max(60).nullable().optional(),
    acceptAgb: z.literal(true),
  }),
  handler: async ({ db, user, params, body, req }) =>
    db.transaction(async (tx) => {
      const [q] = await tx
        .select()
        .from(quotes)
        .where(and(eq(quotes.id, params.id), eq(quotes.companyId, user.companyId!)))
        .for('update');
      if (!q) throw notFound('Angebot');
      if (q.status !== 'sent') throw conflict('Angebot ist nicht mehr offen.', 'quote-not-open');
      if (q.validUntil < berlinDate()) throw conflict('Angebot ist abgelaufen.', 'quote-expired');
      const items = await tx.select().from(quoteItems).where(eq(quoteItems.quoteId, q.id));
      const [cu] = await tx.select().from(companyUsers).where(eq(companyUsers.userId, user.userId));
      const order = await placeOrder(
        tx,
        {
          companyId: q.companyId,
          placedById: user.userId,
          placedByRole: cu?.role ?? 'buyer',
          lines: items.map((i) => ({
            variantId: i.variantId,
            quantity: i.quantity,
            fixedUnitPriceCents: i.unitPriceCents,
          })),
          shippingAddressId: body.shippingAddressId,
          billingAddressId: body.billingAddressId,
          costCenterId: body.costCenterId,
          customerReference: body.customerReference ?? q.quoteNumber,
          paymentMethod: 'invoice',
          quoteId: q.id,
        },
        user,
        req,
      );
      await tx
        .update(quotes)
        .set({ status: 'accepted', acceptedAt: new Date(), orderId: order.id })
        .where(eq(quotes.id, q.id));
      if (q.quoteRequestId)
        await tx
          .update(quoteRequests)
          .set({ status: 'closed' })
          .where(eq(quoteRequests.id, q.quoteRequestId));
      await emitEvent(tx, 'quote.accepted', { quoteNumber: q.quoteNumber, orderNumber: order.orderNumber });
      return { orderId: order.id, orderNumber: order.orderNumber, status: order.status };
    }),
});

route(quotesRouter, '/quotes', {
  method: 'post',
  path: '/:id/decline',
  tag: 'quotes',
  summary: 'Angebot ablehnen',
  access: { kind: 'customer' },
  params: idParam,
  body: z.object({ reason: z.string().trim().max(500).optional() }),
  handler: async ({ db, user, params, body, req }) => {
    const r = await db
      .update(quotes)
      .set({
        status: 'declined',
        note: sql`coalesce(${quotes.note}, '') || ${body.reason ? '\nAbgelehnt: ' + body.reason : ''}`,
      })
      .where(and(eq(quotes.id, params.id), eq(quotes.companyId, user.companyId!), eq(quotes.status, 'sent')))
      .returning({ id: quotes.id });
    if (r.length === 0) throw conflict('Angebot ist nicht mehr offen.', 'quote-not-open');
    await audit(db, user, 'quote.declined', 'quote', params.id, { reason: body.reason }, req);
    return { ok: true };
  },
});

/** Job: abgelaufene Angebote markieren */
export async function expireQuotes(db: DbOrTx) {
  const r = await db
    .update(quotes)
    .set({ status: 'expired' })
    .where(and(eq(quotes.status, 'sent'), lt(quotes.validUntil, berlinDate())))
    .returning({ id: quotes.id });
  return r.length;
}
