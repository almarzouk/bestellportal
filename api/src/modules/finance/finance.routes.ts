import { and, desc, eq, ilike, inArray, lt, or, sql, type SQL } from 'drizzle-orm';
import { Router, type Response } from 'express';
import { z } from 'zod';
import type { DbOrTx } from '../../db/client.js';
import {
  companies,
  creditAccounts,
  creditNotes,
  creditTransactions,
  invoiceItems,
  invoices,
  orderItems,
  orders,
  paymentTerms,
  returnItems,
  returnRequests,
  salesRepAssignments,
  shipmentItems,
  shipments,
} from '../../db/schema/index.js';
import { audit } from '../../lib/audit.js';
import { hasRole, type Principal } from '../../lib/auth.js';
import { berlinDate, formatDateDe } from '../../lib/dates.js';
import { idParam, route } from '../../lib/http.js';
import { offset, pageQuery, paged } from '../../lib/pagination.js';
import { renderPdf } from '../../lib/pdf.js';
import { conflict, notFound } from '../../lib/problem.js';
import { buildXRechnung } from '../../lib/xrechnung.js';
import { assertCompanyAccess } from '../../services/access.service.js';
import { changeCredit, loadOrderFor } from '../orders/order.service.js';

export const financeRouter = Router();

function scopeByUser(
  user: Principal,
  companyCol: typeof invoices.companyId | typeof creditNotes.companyId,
  db: DbOrTx,
): SQL | undefined {
  if (user.kind === 'customer') return eq(companyCol, user.companyId!);
  if (hasRole(user, 'admin', 'inside_sales')) return undefined;
  return inArray(
    companyCol,
    db
      .select({ id: salesRepAssignments.companyId })
      .from(salesRepAssignments)
      .where(eq(salesRepAssignments.userId, user.userId)),
  );
}

route(financeRouter, '/credit-account', {
  method: 'get',
  path: '/',
  tag: 'finance',
  summary: 'Kreditrahmen, Ausschöpfung, offene und überfällige Rechnungen',
  access: { kind: 'user' },
  query: z.object({ companyId: z.string().uuid().optional() }),
  handler: async ({ db, user, query }) => {
    const companyId = user.kind === 'customer' ? user.companyId! : query.companyId;
    if (!companyId) throw notFound('Kunde');
    await assertCompanyAccess(db, user, companyId);
    const [acc] = await db.select().from(creditAccounts).where(eq(creditAccounts.companyId, companyId));
    const today = berlinDate();
    const [open] = await db
      .select({
        openCents: sql<number>`coalesce(sum(${invoices.grossCents}) filter (where ${invoices.status} = 'open'), 0)`,
        overdueCents: sql<number>`coalesce(sum(${invoices.grossCents}) filter (where ${invoices.status} = 'open' and ${invoices.dueDate} < ${today}), 0)`,
        openCount: sql<number>`count(*) filter (where ${invoices.status} = 'open')`,
        overdueCount: sql<number>`count(*) filter (where ${invoices.status} = 'open' and ${invoices.dueDate} < ${today})`,
      })
      .from(invoices)
      .where(eq(invoices.companyId, companyId));
    const [term] = await db
      .select({
        label: paymentTerms.label,
        netDays: paymentTerms.netDays,
        discountPercent: paymentTerms.discountPercent,
        discountDays: paymentTerms.discountDays,
      })
      .from(companies)
      .leftJoin(paymentTerms, eq(paymentTerms.id, companies.paymentTermId))
      .where(eq(companies.id, companyId));
    const limit = acc?.limitCents ?? 0;
    const used = acc?.usedCents ?? 0;
    return {
      companyId,
      limitCents: limit,
      usedCents: used,
      availableCents: Math.max(0, limit - used),
      utilization: limit > 0 ? Math.min(1, used / limit) : 1,
      openInvoicesCents: Number(open?.openCents ?? 0),
      overdueCents: Number(open?.overdueCents ?? 0),
      openInvoiceCount: Number(open?.openCount ?? 0),
      overdueInvoiceCount: Number(open?.overdueCount ?? 0),
      paymentTerm: term ?? null,
    };
  },
});

route(financeRouter, '/credit-account', {
  method: 'get',
  path: '/transactions',
  tag: 'finance',
  summary: 'Buchungen auf dem Kreditkonto',
  access: { kind: 'user' },
  query: pageQuery.extend({ companyId: z.string().uuid().optional() }),
  handler: async ({ db, user, query }) => {
    const companyId = user.kind === 'customer' ? user.companyId! : query.companyId;
    if (!companyId) throw notFound('Kunde');
    await assertCompanyAccess(db, user, companyId);
    const cond = eq(creditTransactions.companyId, companyId);
    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)` })
      .from(creditTransactions)
      .where(cond);
    const rows = await db
      .select()
      .from(creditTransactions)
      .where(cond)
      .orderBy(desc(creditTransactions.createdAt))
      .limit(query.pageSize)
      .offset(offset(query));
    return paged(rows, Number(total), query);
  },
});

route(financeRouter, '/invoices', {
  method: 'get',
  path: '/',
  tag: 'finance',
  summary: 'Rechnungen',
  access: { kind: 'user' },
  query: pageQuery.extend({
    status: z.enum(['open', 'paid', 'cancelled', 'overdue']).optional(),
    companyId: z.string().uuid().optional(),
  }),
  handler: async ({ db, user, query }) => {
    const where: (SQL | undefined)[] = [scopeByUser(user, invoices.companyId, db)];
    if (query.companyId && user.kind === 'staff') where.push(eq(invoices.companyId, query.companyId));
    if (query.status === 'overdue')
      where.push(and(eq(invoices.status, 'open'), lt(invoices.dueDate, berlinDate())));
    else if (query.status) where.push(eq(invoices.status, query.status));
    if (query.q)
      where.push(
        or(
          ilike(invoices.invoiceNumber, '%' + query.q + '%'),
          ilike(orders.orderNumber, '%' + query.q + '%'),
        ),
      );
    const cond = and(...where);
    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)` })
      .from(invoices)
      .innerJoin(orders, eq(orders.id, invoices.orderId))
      .where(cond);
    const today = berlinDate();
    const rows = await db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        status: invoices.status,
        issueDate: invoices.issueDate,
        dueDate: invoices.dueDate,
        netCents: invoices.netCents,
        grossCents: invoices.grossCents,
        paidAt: invoices.paidAt,
        orderId: orders.id,
        orderNumber: orders.orderNumber,
        companyName: companies.name,
        isOverdue: sql<boolean>`${invoices.status} = 'open' and ${invoices.dueDate} < ${today}`,
      })
      .from(invoices)
      .innerJoin(orders, eq(orders.id, invoices.orderId))
      .innerJoin(companies, eq(companies.id, invoices.companyId))
      .where(cond)
      .orderBy(desc(invoices.issueDate), desc(invoices.invoiceNumber))
      .limit(query.pageSize)
      .offset(offset(query));
    return paged(rows, Number(total), query);
  },
});

async function loadInvoice(db: DbOrTx, user: Principal, id: string) {
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, id));
  if (!inv) throw notFound('Rechnung');
  if (user.kind === 'customer' && inv.companyId !== user.companyId) throw notFound('Rechnung');
  if (user.kind === 'staff') await assertCompanyAccess(db, user, inv.companyId);
  return inv;
}

route(financeRouter, '/invoices', {
  method: 'get',
  path: '/:id',
  tag: 'finance',
  summary: 'Rechnungsdetail',
  access: { kind: 'user' },
  params: idParam,
  handler: async ({ db, user, params }) => {
    const inv = await loadInvoice(db, user, params.id);
    const items = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, inv.id));
    const [o] = await db
      .select({ orderNumber: orders.orderNumber, customerReference: orders.customerReference })
      .from(orders)
      .where(eq(orders.id, inv.orderId));
    const [c] = await db
      .select({ name: companies.name, customerNumber: companies.customerNumber, vatId: companies.vatId })
      .from(companies)
      .where(eq(companies.id, inv.companyId));
    return {
      ...inv,
      items,
      order: o,
      company: c,
      isOverdue: inv.status === 'open' && inv.dueDate < berlinDate(),
    };
  },
});

route(financeRouter, '/invoices', {
  method: 'post',
  path: '/:id/mark-paid',
  tag: 'finance',
  summary: 'Zahlungseingang buchen (gibt Kreditrahmen frei)',
  access: { kind: 'staff', roles: ['inside_sales', 'admin'] },
  params: idParam,
  body: z.object({ reference: z.string().trim().min(2).max(80) }),
  handler: async ({ db, user, params, body, req }) =>
    db.transaction(async (tx) => {
      const [inv] = await tx.select().from(invoices).where(eq(invoices.id, params.id)).for('update');
      if (!inv) throw notFound('Rechnung');
      if (inv.status !== 'open') throw conflict('Rechnung ist nicht offen.', 'invoice-not-open');
      await tx.update(invoices).set({ status: 'paid', paidAt: new Date() }).where(eq(invoices.id, inv.id));
      await changeCredit(
        tx,
        inv.companyId,
        -inv.grossCents,
        'payment',
        inv.invoiceNumber + ' / ' + body.reference,
      );
      await audit(
        tx,
        user,
        'invoice.paid',
        'invoice',
        inv.id,
        { reference: body.reference, companyId: inv.companyId },
        req,
      );
      return { ok: true };
    }),
});

route(financeRouter, '/credit-notes', {
  method: 'get',
  path: '/',
  tag: 'finance',
  summary: 'Gutschriften',
  access: { kind: 'user' },
  query: pageQuery,
  handler: async ({ db, user, query }) => {
    const cond = scopeByUser(user, creditNotes.companyId, db);
    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)` })
      .from(creditNotes)
      .where(cond);
    const rows = await db
      .select({
        id: creditNotes.id,
        creditNoteNumber: creditNotes.creditNoteNumber,
        issueDate: creditNotes.issueDate,
        grossCents: creditNotes.grossCents,
        netCents: creditNotes.netCents,
        returnRequestId: creditNotes.returnRequestId,
        returnNumber: returnRequests.returnNumber,
        companyName: companies.name,
      })
      .from(creditNotes)
      .innerJoin(returnRequests, eq(returnRequests.id, creditNotes.returnRequestId))
      .innerJoin(companies, eq(companies.id, creditNotes.companyId))
      .where(cond)
      .orderBy(desc(creditNotes.issueDate))
      .limit(query.pageSize)
      .offset(offset(query));
    return paged(rows, Number(total), query);
  },
});

// ---------------------------------------------------------------- Dokumente (PDF, XRechnung)

function sendFile(res: Response, data: Buffer | string, type: string, filename: string) {
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Disposition', 'attachment; filename="' + filename + '"');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(data);
}

async function companyOf(db: DbOrTx, id: string) {
  const [c] = await db.select().from(companies).where(eq(companies.id, id));
  return c!;
}

route(financeRouter, '/invoices', {
  method: 'get',
  path: '/:id/pdf',
  tag: 'documents',
  summary: 'Rechnung als PDF',
  access: { kind: 'user' },
  params: idParam,
  raw: true,
  handler: async ({ db, user, params, res }) => {
    const inv = await loadInvoice(db, user, params.id);
    const items = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, inv.id));
    const [o] = await db.select().from(orders).where(eq(orders.id, inv.orderId));
    const c = await companyOf(db, inv.companyId);
    const pdf = await renderPdf({
      title: 'Rechnung',
      number: inv.invoiceNumber,
      date: inv.issueDate,
      recipient: inv.billingAddress,
      meta: [
        ['Kundennummer', c.customerNumber],
        ['Bestellung', o?.orderNumber ?? ''],
        ['Ihre Referenz', o?.customerReference ?? '–'],
        ['Leistungsdatum', formatDateDe(inv.issueDate)],
        ['Fällig am', formatDateDe(inv.dueDate)],
        ['USt-IdNr. Kunde', c.vatId],
      ],
      lines: items,
      footerNote:
        inv.status === 'paid'
          ? 'Der Rechnungsbetrag wurde bereits beglichen. Vielen Dank.'
          : 'Bitte überweisen Sie den Betrag bis zum ' +
            formatDateDe(inv.dueDate) +
            ' unter Angabe der Rechnungsnummer.',
    });
    sendFile(res, pdf, 'application/pdf', inv.invoiceNumber + '.pdf');
  },
});

route(financeRouter, '/invoices', {
  method: 'get',
  path: '/:id/xrechnung',
  tag: 'documents',
  summary: 'Rechnung als E-Rechnung (XRechnung 3.0, UBL)',
  access: { kind: 'user' },
  params: idParam,
  raw: true,
  handler: async ({ db, user, params, res }) => {
    const inv = await loadInvoice(db, user, params.id);
    const items = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, inv.id));
    const [o] = await db.select().from(orders).where(eq(orders.id, inv.orderId));
    const c = await companyOf(db, inv.companyId);
    const [term] = c.paymentTermId
      ? await db.select().from(paymentTerms).where(eq(paymentTerms.id, c.paymentTermId))
      : [];
    const xml = buildXRechnung({
      type: 'invoice',
      number: inv.invoiceNumber,
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
      buyerReference: o?.customerReference || c.customerNumber,
      orderReference: o?.orderNumber,
      buyer: {
        name: c.name,
        vatId: c.vatId,
        street: inv.billingAddress.street ?? '',
        postalCode: inv.billingAddress.postalCode ?? '',
        city: inv.billingAddress.city ?? '',
        country: inv.billingAddress.country ?? 'DE',
        email: c.email,
      },
      paymentTermsText: term?.label ?? 'Zahlbar innerhalb von 30 Tagen netto',
      lines: items.map((i) => ({
        id: i.id,
        sku: i.sku,
        name: i.name,
        quantity: i.quantity,
        unitPriceCents: i.unitPriceCents,
        vatRate: i.vatRate,
      })),
    });
    sendFile(res, xml, 'application/xml; charset=utf-8', inv.invoiceNumber + '_xrechnung.xml');
  },
});

route(financeRouter, '/orders', {
  method: 'get',
  path: '/:id/confirmation.pdf',
  tag: 'documents',
  summary: 'Auftragsbestätigung als PDF',
  access: { kind: 'user' },
  params: idParam,
  raw: true,
  handler: async ({ db, user, params, res }) => {
    const o = await loadOrderFor(db, user, params.id);
    if (user.kind === 'staff') await assertCompanyAccess(db, user, o.companyId);
    const items = await db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, o.id))
      .orderBy(orderItems.position);
    const c = await companyOf(db, o.companyId);
    const pdf = await renderPdf({
      title: ['pending_approval', 'credit_hold', 'awaiting_prepayment'].includes(o.status)
        ? 'Bestellübersicht'
        : 'Auftragsbestätigung',
      number: o.orderNumber,
      date: o.createdAt.toISOString().slice(0, 10),
      recipient: o.billingAddress,
      meta: [
        ['Kundennummer', c.customerNumber],
        ['Ihre Referenz', o.customerReference ?? '–'],
        ['Wunschtermin', o.requestedDeliveryDate ? formatDateDe(o.requestedDeliveryDate) : '–'],
        ['Zahlungsart', o.paymentMethod === 'invoice' ? 'Rechnung' : 'Vorkasse'],
      ],
      lines: items,
      footerNote:
        'Lieferadresse: ' +
        [
          o.shippingAddress.recipient,
          o.shippingAddress.street,
          o.shippingAddress.postalCode + ' ' + o.shippingAddress.city,
        ].join(', ') +
        '. Es gelten unsere AGB, akzeptiert am ' +
        formatDateDe(o.agbAcceptedAt.toISOString()) +
        '.',
    });
    sendFile(res, pdf, 'application/pdf', o.orderNumber + '.pdf');
  },
});

route(financeRouter, '/shipments', {
  method: 'get',
  path: '/:id/delivery-note.pdf',
  tag: 'documents',
  summary: 'Lieferschein als PDF',
  access: { kind: 'user' },
  params: idParam,
  raw: true,
  handler: async ({ db, user, params, res }) => {
    const [sh] = await db.select().from(shipments).where(eq(shipments.id, params.id));
    if (!sh) throw notFound('Lieferung');
    const o = await loadOrderFor(db, user, sh.orderId);
    if (user.kind === 'staff') await assertCompanyAccess(db, user, o.companyId);
    const lines = await db
      .select({ sku: orderItems.sku, name: orderItems.name, quantity: shipmentItems.quantity })
      .from(shipmentItems)
      .innerJoin(orderItems, eq(orderItems.id, shipmentItems.orderItemId))
      .where(eq(shipmentItems.shipmentId, sh.id));
    const pdf = await renderPdf({
      title: 'Lieferschein',
      number: sh.shipmentNumber,
      date: (sh.shippedAt ?? sh.createdAt).toISOString().slice(0, 10),
      recipient: o.shippingAddress,
      meta: [
        ['Bestellung', o.orderNumber],
        ['Ihre Referenz', o.customerReference ?? '–'],
        ['Versand', sh.carrier],
        ['Sendung', sh.trackingNumber ?? '–'],
      ],
      lines,
      withoutPrices: true,
    });
    sendFile(res, pdf, 'application/pdf', sh.shipmentNumber + '.pdf');
  },
});

route(financeRouter, '/credit-notes', {
  method: 'get',
  path: '/:id/pdf',
  tag: 'documents',
  summary: 'Gutschrift als PDF',
  access: { kind: 'user' },
  params: idParam,
  raw: true,
  handler: async ({ db, user, params, res }) => {
    const [cn] = await db.select().from(creditNotes).where(eq(creditNotes.id, params.id));
    if (!cn || (user.kind === 'customer' && cn.companyId !== user.companyId)) throw notFound('Gutschrift');
    if (user.kind === 'staff') await assertCompanyAccess(db, user, cn.companyId);
    const [rr] = await db.select().from(returnRequests).where(eq(returnRequests.id, cn.returnRequestId));
    const lines = await db
      .select({
        sku: orderItems.sku,
        name: orderItems.name,
        quantity: returnItems.quantity,
        unitPriceCents: orderItems.unitPriceCents,
        vatRate: orderItems.vatRate,
      })
      .from(returnItems)
      .innerJoin(orderItems, eq(orderItems.id, returnItems.orderItemId))
      .where(eq(returnItems.returnRequestId, cn.returnRequestId));
    const [o] = await db.select().from(orders).where(eq(orders.id, rr!.orderId));
    const c = await companyOf(db, cn.companyId);
    const inv = cn.invoiceId
      ? (await db.select().from(invoices).where(eq(invoices.id, cn.invoiceId)))[0]
      : undefined;
    const pdf = await renderPdf({
      title: 'Gutschrift',
      number: cn.creditNoteNumber,
      date: cn.issueDate,
      recipient: o!.billingAddress,
      meta: [
        ['Kundennummer', c.customerNumber],
        ['Retoure', rr!.returnNumber],
        ['Bestellung', o!.orderNumber],
        ['Zu Rechnung', inv?.invoiceNumber ?? '–'],
      ],
      lines,
      footerNote: 'Der Betrag wird mit offenen Forderungen verrechnet bzw. Ihrem Konto gutgeschrieben.',
    });
    sendFile(res, pdf, 'application/pdf', cn.creditNoteNumber + '.pdf');
  },
});
