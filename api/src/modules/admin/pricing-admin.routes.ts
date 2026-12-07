import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import {
  categories,
  companies,
  contractPrices,
  customerPrices,
  priceListItems,
  priceLists,
  productVariants,
  products,
  promotions,
  tierPrices,
} from '../../db/schema/index.js';
import { resolvePrice } from '../../domain/pricing.js';
import { audit } from '../../lib/audit.js';
import { idParam, route } from '../../lib/http.js';
import { offset, pageQuery, paged } from '../../lib/pagination.js';
import { conflict, notFound, unprocessable } from '../../lib/problem.js';
import { loadCandidates } from '../../services/pricing.service.js';
import { outerId } from '../../db/sql.js';

export const pricingAdminRouter = Router();
const B = '/admin/pricing';
const PRICING = { kind: 'staff', roles: ['admin'] } as const;
const READ = { kind: 'staff', roles: ['admin', 'inside_sales'] } as const;
const cents = z.number().int().min(1).max(100_000_000);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// ---------------------------------------------------------------- Preislisten

route(pricingAdminRouter, B, {
  method: 'get',
  path: '/price-lists',
  tag: 'admin-pricing',
  summary: 'Preislisten mit Anzahl Positionen und Kunden',
  access: READ,
  handler: async ({ db }) =>
    db
      .select({
        id: priceLists.id,
        code: priceLists.code,
        name: priceLists.name,
        isDefault: priceLists.isDefault,
        itemCount: sql<number>`(select count(*) from price_list_items i where i.price_list_id = ${outerId(priceLists)})`,
        customerCount: sql<number>`(select count(*) from companies c where c.price_list_id = ${outerId(priceLists)})`,
      })
      .from(priceLists)
      .orderBy(asc(priceLists.name)),
});

route(pricingAdminRouter, B, {
  method: 'post',
  path: '/price-lists',
  tag: 'admin-pricing',
  summary: 'Preisliste anlegen (optional als Kopie mit Auf-/Abschlag)',
  access: PRICING,
  status: 201,
  body: z.object({
    code: z
      .string()
      .trim()
      .regex(/^[A-Z0-9_-]{2,20}$/),
    name: z.string().trim().min(2).max(80),
    copyFromId: z.string().uuid().optional(),
    adjustPercent: z.number().min(-50).max(100).default(0),
  }),
  handler: async ({ db, user, body, req }) =>
    db.transaction(async (tx) => {
      const [dup] = await tx.select().from(priceLists).where(eq(priceLists.code, body.code));
      if (dup) throw conflict('Code bereits vergeben.', 'duplicate-code');
      const [pl] = await tx.insert(priceLists).values({ code: body.code, name: body.name }).returning();
      if (body.copyFromId) {
        await tx.execute(sql`
          insert into price_list_items (price_list_id, variant_id, price_cents)
          select ${pl!.id}, variant_id, greatest(1, round(price_cents * (1 + ${body.adjustPercent}::numeric / 100)))::int
          from price_list_items where price_list_id = ${body.copyFromId}`);
      }
      await audit(tx, user, 'price_list.created', 'price_list', pl!.id, body, req);
      return pl;
    }),
});

route(pricingAdminRouter, B, {
  method: 'patch',
  path: '/price-lists/:id',
  tag: 'admin-pricing',
  summary: 'Preisliste umbenennen oder als Standard setzen',
  access: PRICING,
  params: idParam,
  body: z.object({ name: z.string().trim().min(2).max(80).optional(), isDefault: z.boolean().optional() }),
  handler: async ({ db, params, body }) =>
    db.transaction(async (tx) => {
      if (body.isDefault) await tx.update(priceLists).set({ isDefault: false });
      const [pl] = await tx.update(priceLists).set(body).where(eq(priceLists.id, params.id)).returning();
      if (!pl) throw notFound('Preisliste');
      return pl;
    }),
});

route(pricingAdminRouter, B, {
  method: 'get',
  path: '/price-lists/:id/items',
  tag: 'admin-pricing',
  summary: 'Positionen einer Preisliste',
  access: READ,
  params: idParam,
  query: pageQuery,
  handler: async ({ db, params, query }) => {
    const cond = and(
      eq(priceListItems.priceListId, params.id),
      query.q
        ? or(ilike(productVariants.sku, '%' + query.q + '%'), ilike(products.name, '%' + query.q + '%'))
        : undefined,
    );
    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)` })
      .from(priceListItems)
      .innerJoin(productVariants, eq(productVariants.id, priceListItems.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(cond);
    const rows = await db
      .select({
        variantId: priceListItems.variantId,
        priceCents: priceListItems.priceCents,
        sku: productVariants.sku,
        name: sql<string>`${products.name} || ' – ' || ${productVariants.name}`,
        category: categories.name,
      })
      .from(priceListItems)
      .innerJoin(productVariants, eq(productVariants.id, priceListItems.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(cond)
      .orderBy(asc(productVariants.sku))
      .limit(query.pageSize)
      .offset(offset(query));
    return paged(rows, Number(total), query);
  },
});

route(pricingAdminRouter, B, {
  method: 'put',
  path: '/price-lists/:id/items/:variantId',
  tag: 'admin-pricing',
  summary: 'Listenpreis einer Variante setzen',
  access: PRICING,
  params: z.object({ id: z.string().uuid(), variantId: z.string().uuid() }),
  body: z.object({ priceCents: cents }),
  handler: async ({ db, user, params, body, req }) => {
    await db
      .insert(priceListItems)
      .values({ priceListId: params.id, variantId: params.variantId, priceCents: body.priceCents })
      .onConflictDoUpdate({
        target: [priceListItems.priceListId, priceListItems.variantId],
        set: { priceCents: body.priceCents },
      });
    await audit(
      db,
      user,
      'price.list_item_set',
      'variant',
      params.variantId,
      { priceListId: params.id, ...body },
      req,
    );
    return { ok: true };
  },
});

// ---------------------------------------------------------------- Kundenpreise

route(pricingAdminRouter, B, {
  method: 'get',
  path: '/customer-prices',
  tag: 'admin-pricing',
  summary: 'Kundenpreise eines Kunden',
  access: READ,
  query: z.object({ companyId: z.string().uuid() }),
  handler: async ({ db, query }) =>
    db
      .select({
        variantId: customerPrices.variantId,
        priceCents: customerPrices.priceCents,
        sku: productVariants.sku,
        name: sql<string>`${products.name} || ' – ' || ${productVariants.name}`,
      })
      .from(customerPrices)
      .innerJoin(productVariants, eq(productVariants.id, customerPrices.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(eq(customerPrices.companyId, query.companyId))
      .orderBy(asc(productVariants.sku)),
});

route(pricingAdminRouter, B, {
  method: 'put',
  path: '/customer-prices',
  tag: 'admin-pricing',
  summary: 'Kundenpreis setzen',
  access: PRICING,
  body: z.object({ companyId: z.string().uuid(), variantId: z.string().uuid(), priceCents: cents }),
  handler: async ({ db, user, body, req }) => {
    const [c] = await db.select({ id: companies.id }).from(companies).where(eq(companies.id, body.companyId));
    if (!c) throw notFound('Kunde');
    await db
      .insert(customerPrices)
      .values(body)
      .onConflictDoUpdate({
        target: [customerPrices.companyId, customerPrices.variantId],
        set: { priceCents: body.priceCents },
      });
    await audit(db, user, 'price.customer_set', 'variant', body.variantId, body, req);
    return { ok: true };
  },
});

route(pricingAdminRouter, B, {
  method: 'delete',
  path: '/customer-prices/:companyId/:variantId',
  tag: 'admin-pricing',
  summary: 'Kundenpreis entfernen',
  access: PRICING,
  params: z.object({ companyId: z.string().uuid(), variantId: z.string().uuid() }),
  handler: async ({ db, params }) => {
    await db
      .delete(customerPrices)
      .where(
        and(eq(customerPrices.companyId, params.companyId), eq(customerPrices.variantId, params.variantId)),
      );
    return undefined;
  },
});

// ---------------------------------------------------------------- Staffelpreise

route(pricingAdminRouter, B, {
  method: 'get',
  path: '/tier-prices',
  tag: 'admin-pricing',
  summary: 'Staffelpreise einer Variante',
  access: READ,
  query: z.object({ variantId: z.string().uuid() }),
  handler: async ({ db, query }) =>
    db
      .select({ t: tierPrices, priceList: priceLists.name })
      .from(tierPrices)
      .leftJoin(priceLists, eq(priceLists.id, tierPrices.priceListId))
      .where(eq(tierPrices.variantId, query.variantId))
      .orderBy(asc(tierPrices.minQuantity)),
});

route(pricingAdminRouter, B, {
  method: 'post',
  path: '/tier-prices',
  tag: 'admin-pricing',
  summary: 'Staffelpreis anlegen',
  access: PRICING,
  status: 201,
  body: z.object({
    variantId: z.string().uuid(),
    priceListId: z.string().uuid().nullable().optional(),
    minQuantity: z.number().int().min(2).max(1_000_000),
    priceCents: cents,
  }),
  handler: async ({ db, body }) => {
    const [t] = await db.insert(tierPrices).values(body).returning();
    return t;
  },
});

route(pricingAdminRouter, B, {
  method: 'delete',
  path: '/tier-prices/:id',
  tag: 'admin-pricing',
  summary: 'Staffelpreis löschen',
  access: PRICING,
  params: idParam,
  handler: async ({ db, params }) => {
    const r = await db
      .delete(tierPrices)
      .where(eq(tierPrices.id, params.id))
      .returning({ id: tierPrices.id });
    if (r.length === 0) throw notFound('Staffelpreis');
    return undefined;
  },
});

// ---------------------------------------------------------------- Vertragspreise

const contractBody = z
  .object({
    companyId: z.string().uuid(),
    variantId: z.string().uuid(),
    contractNumber: z.string().trim().min(2).max(40),
    priceCents: cents,
    validFrom: isoDate,
    validTo: isoDate,
  })
  .refine((b) => b.validFrom <= b.validTo, 'Gültig-bis muss nach Gültig-ab liegen');

route(pricingAdminRouter, B, {
  method: 'get',
  path: '/contract-prices',
  tag: 'admin-pricing',
  summary: 'Vertragspreise (optional je Kunde)',
  access: READ,
  query: pageQuery.extend({ companyId: z.string().uuid().optional() }),
  handler: async ({ db, query }) => {
    const cond = query.companyId ? eq(contractPrices.companyId, query.companyId) : undefined;
    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)` })
      .from(contractPrices)
      .where(cond);
    const rows = await db
      .select({
        c: contractPrices,
        companyName: companies.name,
        sku: productVariants.sku,
        name: sql<string>`${products.name} || ' – ' || ${productVariants.name}`,
      })
      .from(contractPrices)
      .innerJoin(companies, eq(companies.id, contractPrices.companyId))
      .innerJoin(productVariants, eq(productVariants.id, contractPrices.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(cond)
      .orderBy(desc(contractPrices.validTo))
      .limit(query.pageSize)
      .offset(offset(query));
    return paged(
      rows.map((r) => ({ ...r.c, companyName: r.companyName, sku: r.sku, name: r.name })),
      Number(total),
      query,
    );
  },
});

route(pricingAdminRouter, B, {
  method: 'post',
  path: '/contract-prices',
  tag: 'admin-pricing',
  summary: 'Vertragspreis mit Laufzeit anlegen',
  access: PRICING,
  status: 201,
  body: contractBody,
  handler: async ({ db, user, body, req }) => {
    const [c] = await db.insert(contractPrices).values(body).returning();
    await audit(db, user, 'price.contract_created', 'variant', body.variantId, body, req);
    return c;
  },
});

route(pricingAdminRouter, B, {
  method: 'delete',
  path: '/contract-prices/:id',
  tag: 'admin-pricing',
  summary: 'Vertragspreis löschen',
  access: PRICING,
  params: idParam,
  handler: async ({ db, params }) => {
    const r = await db
      .delete(contractPrices)
      .where(eq(contractPrices.id, params.id))
      .returning({ id: contractPrices.id });
    if (r.length === 0) throw notFound('Vertragspreis');
    return undefined;
  },
});

// ---------------------------------------------------------------- Aktionen

const promoBody = z
  .object({
    name: z.string().trim().min(2).max(80),
    variantId: z.string().uuid().nullable().optional(),
    categoryId: z.string().uuid().nullable().optional(),
    discountPercent: z.number().int().min(1).max(90).nullable().optional(),
    fixedPriceCents: cents.nullable().optional(),
    validFrom: z.coerce.date(),
    validTo: z.coerce.date(),
    isActive: z.boolean().default(true),
  })
  .refine((b) => !!b.variantId !== !!b.categoryId, 'Entweder Variante oder Kategorie angeben')
  .refine(
    (b) => (b.discountPercent != null) !== (b.fixedPriceCents != null),
    'Entweder Rabatt oder Festpreis angeben',
  )
  .refine((b) => b.validFrom < b.validTo, 'Zeitraum ungültig');

route(pricingAdminRouter, B, {
  method: 'get',
  path: '/promotions',
  tag: 'admin-pricing',
  summary: 'Aktionen',
  access: READ,
  handler: async ({ db }) => {
    const rows = await db
      .select({ p: promotions, sku: productVariants.sku, categoryName: categories.name })
      .from(promotions)
      .leftJoin(productVariants, eq(productVariants.id, promotions.variantId))
      .leftJoin(categories, eq(categories.id, promotions.categoryId))
      .orderBy(desc(promotions.validFrom));
    const now = Date.now();
    return rows.map(({ p, sku, categoryName }) => ({
      ...p,
      sku,
      categoryName,
      state: !p.isActive
        ? 'inactive'
        : p.validTo.getTime() < now
          ? 'expired'
          : p.validFrom.getTime() > now
            ? 'scheduled'
            : 'running',
    }));
  },
});

route(pricingAdminRouter, B, {
  method: 'post',
  path: '/promotions',
  tag: 'admin-pricing',
  summary: 'Befristete Aktion anlegen',
  access: PRICING,
  status: 201,
  body: promoBody,
  handler: async ({ db, user, body, req }) => {
    const [p] = await db.insert(promotions).values(body).returning();
    await audit(db, user, 'promotion.created', 'promotion', p!.id, { name: body.name }, req);
    return p;
  },
});

route(pricingAdminRouter, B, {
  method: 'patch',
  path: '/promotions/:id',
  tag: 'admin-pricing',
  summary: 'Aktion ändern oder beenden',
  access: PRICING,
  params: idParam,
  body: z.object({
    name: z.string().trim().min(2).max(80).optional(),
    validTo: z.coerce.date().optional(),
    isActive: z.boolean().optional(),
  }),
  handler: async ({ db, params, body }) => {
    const [p] = await db.update(promotions).set(body).where(eq(promotions.id, params.id)).returning();
    if (!p) throw notFound('Aktion');
    return p;
  },
});

route(pricingAdminRouter, B, {
  method: 'delete',
  path: '/promotions/:id',
  tag: 'admin-pricing',
  summary: 'Aktion löschen',
  access: PRICING,
  params: idParam,
  handler: async ({ db, params }) => {
    const r = await db
      .delete(promotions)
      .where(eq(promotions.id, params.id))
      .returning({ id: promotions.id });
    if (r.length === 0) throw notFound('Aktion');
    return undefined;
  },
});

route(pricingAdminRouter, B, {
  method: 'get',
  path: '/explain',
  tag: 'admin-pricing',
  summary: 'Preisfindung erklären: alle Kandidaten und das Ergebnis für Kunde, Variante und Menge',
  access: READ,
  query: z.object({
    companyId: z.string().uuid().optional(),
    variantId: z.string().uuid(),
    qty: z.coerce.number().int().min(1).default(1),
  }),
  handler: async ({ db, query }) => {
    const cands = await loadCandidates(db, query.companyId ?? null, [query.variantId]);
    const c = cands.get(query.variantId);
    if (!c) throw unprocessable('Variante unbekannt.', 'invalid-variant');
    return { candidates: c, result: resolvePrice(c, query.qty) };
  },
});
