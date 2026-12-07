import { Router } from 'express';
import { z } from 'zod';
import { route } from '../../lib/http.js';
import { pageQuery } from '../../lib/pagination.js';
import { notFound } from '../../lib/problem.js';
import { pricingCompany } from '../../services/access.service.js';
import { priceVariants } from '../../services/pricing.service.js';
import { applyPackaging } from '../../domain/packaging.js';
import { and, eq } from 'drizzle-orm';
import { packagingUnits, productVariants } from '../../db/schema/index.js';
import { categoryTree, facets, listProducts, productDetail, searchVariants } from './catalog.service.js';

export const catalogRouter = Router();
const B = '/catalog';
const USER = { kind: 'user' } as const;
const forCompany = z.object({ companyId: z.string().uuid().optional() });

route(catalogRouter, B, {
  method: 'get',
  path: '/categories',
  tag: 'catalog',
  summary: 'Kategoriebaum mit Produktanzahl',
  access: USER,
  handler: async ({ db }) => categoryTree(db),
});

route(catalogRouter, B, {
  method: 'get',
  path: '/facets',
  tag: 'catalog',
  summary: 'Filter (Marken, Merkmale) für eine Kategorie',
  access: USER,
  query: z.object({ category: z.string().max(80).optional() }),
  handler: async ({ db, query }) => facets(db, query.category),
});

route(catalogRouter, B, {
  method: 'get',
  path: '/products',
  tag: 'catalog',
  summary: 'Produkte mit Filtern, Suche und kundenspezifischem Ab-Preis',
  access: USER,
  query: pageQuery.extend({
    category: z.string().max(80).optional(),
    brand: z.string().max(200).optional(),
    attr: z.string().max(300).optional(),
    inStock: z.coerce.boolean().optional(),
    companyId: z.string().uuid().optional(),
  }),
  handler: async ({ db, user, query }) =>
    listProducts(db, await pricingCompany(db, user, query.companyId), query),
});

route(catalogRouter, B, {
  method: 'get',
  path: '/products/:slug',
  tag: 'catalog',
  summary: 'Produktdetail mit Varianten, VPE, Bestand, Preisen und Staffeln',
  access: USER,
  params: z.object({ slug: z.string().min(1).max(160) }),
  query: forCompany,
  handler: async ({ db, user, params, query }) =>
    productDetail(db, await pricingCompany(db, user, query.companyId), params.slug, user.kind === 'staff'),
});

route(catalogRouter, B, {
  method: 'get',
  path: '/variants/:id/price',
  tag: 'catalog',
  summary: 'Preis einer Variante für eine Menge (inkl. VPE-Rundung)',
  access: USER,
  params: z.object({ id: z.string().uuid() }),
  query: forCompany.extend({ qty: z.coerce.number().int().min(1).max(1_000_000) }),
  handler: async ({ db, user, params, query }) => {
    const [v] = await db
      .select({ id: productVariants.id, pack: packagingUnits })
      .from(productVariants)
      .leftJoin(packagingUnits, eq(packagingUnits.variantId, productVariants.id))
      .where(and(eq(productVariants.id, params.id), eq(productVariants.isActive, true)));
    if (!v) throw notFound('Artikel');
    const pack = v.pack ?? { quantityPerUnit: 1, minOrderQuantity: 1, unitName: 'Stück' };
    const pk = applyPackaging(query.qty, pack);
    const qty = pk.ok ? pk.quantity : pk.minimum;
    const companyId = await pricingCompany(db, user, query.companyId);
    const price =
      (await priceVariants(db, companyId, [{ variantId: v.id, quantity: qty }])).get(v.id) ?? null;
    return {
      requestedQuantity: query.qty,
      quantity: qty,
      packaging: pack,
      packagingResult: pk,
      price,
      lineNetCents: price ? price.unitPriceCents * qty : null,
    };
  },
});

route(catalogRouter, B, {
  method: 'get',
  path: '/variants',
  tag: 'catalog',
  summary: 'Artikel nach Artikelnummer, EAN oder Name suchen (Schnellbestellung)',
  access: USER,
  query: forCompany.extend({
    q: z.string().trim().min(2).max(60),
    limit: z.coerce.number().int().min(1).max(25).default(10),
  }),
  handler: async ({ db, user, query }) =>
    searchVariants(db, await pricingCompany(db, user, query.companyId), query.q, query.limit),
});
