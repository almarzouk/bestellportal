import { and, asc, eq, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import {
  attributeValues,
  attributes,
  categories,
  packagingUnits,
  productMedia,
  productRelations,
  productVariants,
  products,
  stockLevels,
} from '../../db/schema/index.js';
import { audit } from '../../lib/audit.js';
import { idParam, route } from '../../lib/http.js';
import { pageQuery } from '../../lib/pagination.js';
import { conflict, notFound } from '../../lib/problem.js';
import { listProducts, productDetail } from '../catalog/catalog.service.js';

export const catalogAdminRouter = Router();
const B = '/admin/catalog';
const ADMIN = { kind: 'staff', roles: ['admin'] } as const;
const STAFF = { kind: 'staff' } as const;

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);

route(catalogAdminRouter, B, {
  method: 'get',
  path: '/products',
  tag: 'admin-catalog',
  summary: 'Produktverwaltung: Liste inkl. inaktiver Produkte',
  access: STAFF,
  query: pageQuery.extend({
    category: z.string().optional(),
    includeInactive: z.coerce.boolean().default(true),
  }),
  handler: async ({ db, query }) => listProducts(db, null, query),
});

route(catalogAdminRouter, B, {
  method: 'get',
  path: '/products/:id',
  tag: 'admin-catalog',
  summary: 'Produkt zur Bearbeitung',
  access: STAFF,
  params: idParam,
  handler: async ({ db, params }) => productDetail(db, null, params.id, true),
});

const productBody = z.object({
  categoryId: z.string().uuid(),
  name: z.string().trim().min(2).max(160),
  brand: z.string().trim().max(80).nullable().optional(),
  description: z.string().max(8000).default(''),
  vatRate: z.union([z.literal(19), z.literal(7)]).default(19),
  isActive: z.boolean().default(true),
});

route(catalogAdminRouter, B, {
  method: 'post',
  path: '/products',
  tag: 'admin-catalog',
  summary: 'Produkt anlegen',
  access: ADMIN,
  status: 201,
  body: productBody,
  handler: async ({ db, user, body, req }) => {
    let slug = slugify(body.name);
    const [dup] = await db.select({ id: products.id }).from(products).where(eq(products.slug, slug));
    if (dup) slug = slug + '-' + Math.random().toString(36).slice(2, 6);
    const [p] = await db
      .insert(products)
      .values({ ...body, slug })
      .returning();
    await audit(db, user, 'product.created', 'product', p!.id, { name: body.name }, req);
    return p;
  },
});

route(catalogAdminRouter, B, {
  method: 'patch',
  path: '/products/:id',
  tag: 'admin-catalog',
  summary: 'Produkt ändern (inkl. aktiv/inaktiv)',
  access: ADMIN,
  params: idParam,
  body: productBody.partial(),
  handler: async ({ db, user, params, body, req }) => {
    const [p] = await db
      .update(products)
      .set({ ...body, updatedAt: new Date() })
      .where(eq(products.id, params.id))
      .returning();
    if (!p) throw notFound('Produkt');
    await audit(db, user, 'product.updated', 'product', p.id, body, req);
    return p;
  },
});

const variantBody = z.object({
  sku: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .regex(/^[A-Z0-9-]+$/i),
  name: z.string().trim().min(1).max(120),
  ean: z
    .string()
    .regex(/^\d{8,14}$/)
    .nullable()
    .optional(),
  baseUnit: z.string().trim().min(1).max(20).default('Stück'),
  weightGrams: z.number().int().min(0).nullable().optional(),
  isActive: z.boolean().default(true),
});

route(catalogAdminRouter, B, {
  method: 'post',
  path: '/products/:id/variants',
  tag: 'admin-catalog',
  summary: 'Variante anlegen (mit VPE und Bestand 0)',
  access: ADMIN,
  params: idParam,
  status: 201,
  body: variantBody.extend({
    packaging: z
      .object({
        unitName: z.string().max(30),
        quantityPerUnit: z.number().int().min(1),
        minOrderQuantity: z.number().int().min(1),
      })
      .optional(),
  }),
  handler: async ({ db, params, body }) =>
    db.transaction(async (tx) => {
      const [p] = await tx.select({ id: products.id }).from(products).where(eq(products.id, params.id));
      if (!p) throw notFound('Produkt');
      const [dup] = await tx
        .select({ id: productVariants.id })
        .from(productVariants)
        .where(eq(productVariants.sku, body.sku.toUpperCase()));
      if (dup) throw conflict('Artikelnummer existiert bereits.', 'duplicate-sku');
      const { packaging, ...v } = body;
      const [created] = await tx
        .insert(productVariants)
        .values({ ...v, sku: v.sku.toUpperCase(), productId: p.id })
        .returning();
      await tx.insert(packagingUnits).values({ variantId: created!.id, ...(packaging ?? {}) });
      await tx.insert(stockLevels).values({ variantId: created!.id, onHand: 0 });
      return created;
    }),
});

route(catalogAdminRouter, B, {
  method: 'patch',
  path: '/variants/:id',
  tag: 'admin-catalog',
  summary: 'Variante ändern',
  access: ADMIN,
  params: idParam,
  body: variantBody.omit({ sku: true }).partial(),
  handler: async ({ db, params, body }) => {
    const [v] = await db
      .update(productVariants)
      .set(body)
      .where(eq(productVariants.id, params.id))
      .returning();
    if (!v) throw notFound('Variante');
    return v;
  },
});

route(catalogAdminRouter, B, {
  method: 'put',
  path: '/variants/:id/packaging',
  tag: 'admin-catalog',
  summary: 'Verpackungseinheit und Mindestmenge setzen',
  access: ADMIN,
  params: idParam,
  body: z.object({
    unitName: z.string().trim().min(1).max(30),
    quantityPerUnit: z.number().int().min(1).max(10_000),
    minOrderQuantity: z.number().int().min(1).max(100_000),
  }),
  handler: async ({ db, params, body }) => {
    await db
      .insert(packagingUnits)
      .values({ variantId: params.id, ...body })
      .onConflictDoUpdate({ target: packagingUnits.variantId, set: body });
    return { ok: true };
  },
});

route(catalogAdminRouter, B, {
  method: 'put',
  path: '/variants/:id/stock',
  tag: 'admin-catalog',
  summary: 'Lagerbestand und erwarteten Wareneingang setzen',
  access: { kind: 'staff', roles: ['admin', 'inside_sales'] },
  params: idParam,
  body: z.object({
    onHand: z.number().int().min(0).max(10_000_000),
    restockDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
  }),
  handler: async ({ db, user, params, body, req }) => {
    await db
      .insert(stockLevels)
      .values({ variantId: params.id, ...body })
      .onConflictDoUpdate({ target: stockLevels.variantId, set: { ...body, updatedAt: new Date() } });
    await audit(db, user, 'stock.updated', 'variant', params.id, body, req);
    return { ok: true };
  },
});

route(catalogAdminRouter, B, {
  method: 'put',
  path: '/variants/:id/attributes',
  tag: 'admin-catalog',
  summary: 'Merkmale einer Variante setzen',
  access: ADMIN,
  params: idParam,
  body: z.object({
    values: z
      .array(z.object({ attributeId: z.string().uuid(), value: z.string().trim().min(1).max(80) }))
      .max(30),
  }),
  handler: async ({ db, params, body }) =>
    db.transaction(async (tx) => {
      await tx.delete(attributeValues).where(eq(attributeValues.variantId, params.id));
      if (body.values.length)
        await tx.insert(attributeValues).values(body.values.map((v) => ({ ...v, variantId: params.id })));
      return { ok: true };
    }),
});

route(catalogAdminRouter, B, {
  method: 'post',
  path: '/products/:id/media',
  tag: 'admin-catalog',
  summary: 'Bild oder Datenblatt verknüpfen',
  access: ADMIN,
  params: idParam,
  status: 201,
  body: z.object({
    kind: z.enum(['image', 'datasheet']),
    url: z
      .string()
      .max(500)
      .refine((u) => u.startsWith('/') || u.startsWith('https://'), 'Nur relative Pfade oder https-URLs'),
    alt: z.string().max(200).default(''),
  }),
  handler: async ({ db, params, body }) => {
    const [{ n } = { n: 0 }] = await db
      .select({ n: sql<number>`count(*)` })
      .from(productMedia)
      .where(eq(productMedia.productId, params.id));
    const [m] = await db
      .insert(productMedia)
      .values({ ...body, productId: params.id, sortOrder: Number(n) })
      .returning();
    return m;
  },
});

route(catalogAdminRouter, B, {
  method: 'delete',
  path: '/media/:id',
  tag: 'admin-catalog',
  summary: 'Medium entfernen',
  access: ADMIN,
  params: idParam,
  handler: async ({ db, params }) => {
    const r = await db
      .delete(productMedia)
      .where(eq(productMedia.id, params.id))
      .returning({ id: productMedia.id });
    if (r.length === 0) throw notFound('Medium');
    return undefined;
  },
});

route(catalogAdminRouter, B, {
  method: 'put',
  path: '/products/:id/relations',
  tag: 'admin-catalog',
  summary: 'Alternativ- und Zubehörartikel festlegen',
  access: ADMIN,
  params: idParam,
  body: z.object({
    relations: z
      .array(z.object({ relatedProductId: z.string().uuid(), type: z.enum(['alternative', 'accessory']) }))
      .max(30),
  }),
  handler: async ({ db, params, body }) =>
    db.transaction(async (tx) => {
      await tx.delete(productRelations).where(eq(productRelations.productId, params.id));
      const rel = body.relations.filter((r) => r.relatedProductId !== params.id);
      if (rel.length)
        await tx.insert(productRelations).values(rel.map((r) => ({ ...r, productId: params.id })));
      return { ok: true };
    }),
});

// ---------------------------------------------------------------- Kategorien & Merkmale

route(catalogAdminRouter, B, {
  method: 'post',
  path: '/categories',
  tag: 'admin-catalog',
  summary: 'Kategorie anlegen',
  access: ADMIN,
  status: 201,
  body: z.object({
    name: z.string().trim().min(2).max(80),
    parentId: z.string().uuid().nullable().optional(),
    description: z.string().max(1000).optional(),
    sortOrder: z.number().int().default(0),
  }),
  handler: async ({ db, body }) => {
    const slug = slugify(body.name);
    const [dup] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, slug));
    if (dup) throw conflict('Kategorie existiert bereits.', 'duplicate-category');
    const [c] = await db
      .insert(categories)
      .values({ ...body, slug })
      .returning();
    return c;
  },
});

route(catalogAdminRouter, B, {
  method: 'patch',
  path: '/categories/:id',
  tag: 'admin-catalog',
  summary: 'Kategorie ändern',
  access: ADMIN,
  params: idParam,
  body: z.object({
    name: z.string().trim().min(2).max(80).optional(),
    parentId: z.string().uuid().nullable().optional(),
    description: z.string().max(1000).nullable().optional(),
    sortOrder: z.number().int().optional(),
  }),
  handler: async ({ db, params, body }) => {
    if (body.parentId === params.id)
      throw conflict('Kategorie kann nicht ihr eigener Elternknoten sein.', 'cycle');
    const [c] = await db.update(categories).set(body).where(eq(categories.id, params.id)).returning();
    if (!c) throw notFound('Kategorie');
    return c;
  },
});

route(catalogAdminRouter, B, {
  method: 'get',
  path: '/attributes',
  tag: 'admin-catalog',
  summary: 'Merkmale',
  access: STAFF,
  handler: async ({ db }) => db.select().from(attributes).orderBy(asc(attributes.name)),
});

route(catalogAdminRouter, B, {
  method: 'post',
  path: '/attributes',
  tag: 'admin-catalog',
  summary: 'Merkmal anlegen',
  access: ADMIN,
  status: 201,
  body: z.object({
    code: z
      .string()
      .trim()
      .regex(/^[a-z0-9_]{2,40}$/),
    name: z.string().trim().min(2).max(60),
    unit: z.string().max(20).nullable().optional(),
    isFilterable: z.boolean().default(true),
  }),
  handler: async ({ db, body }) => {
    const [dup] = await db
      .select()
      .from(attributes)
      .where(and(eq(attributes.code, body.code)));
    if (dup) throw conflict('Merkmal existiert bereits.', 'duplicate-attribute');
    const [a] = await db.insert(attributes).values(body).returning();
    return a;
  },
});
