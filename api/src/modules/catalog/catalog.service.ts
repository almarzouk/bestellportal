import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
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
import { nextTier } from '../../domain/pricing.js';
import { offset, paged } from '../../lib/pagination.js';
import { notFound } from '../../lib/problem.js';
import { priceVariants } from '../../services/pricing.service.js';
import { outerId } from '../../db/sql.js';

export interface ProductQuery {
  page: number;
  pageSize: number;
  q?: string;
  category?: string;
  brand?: string;
  attr?: string;
  inStock?: boolean;
  sort?: string;
  includeInactive?: boolean;
}

/** Kategorie inkl. aller Unterkategorien */
async function categoryIds(tx: DbOrTx, slug: string): Promise<string[]> {
  const res = await tx.execute<{ id: string }>(sql`
    with recursive tree as (
      select id from categories where slug = ${slug}
      union all
      select c.id from categories c join tree t on c.parent_id = t.id
    ) select id from tree`);
  return res.rows.map((r) => r.id);
}

export async function listProducts(tx: DbOrTx, companyId: string | null, q: ProductQuery) {
  const where: SQL[] = [];
  if (!q.includeInactive) where.push(eq(products.isActive, true));
  if (q.q) {
    const term = q.q.trim();
    where.push(
      or(
        sql`to_tsvector('german', ${products.name} || ' ' || coalesce(${products.brand}, '') || ' ' || ${products.description}) @@ websearch_to_tsquery('german', ${term})`,
        ilike(products.name, `%${term}%`),
        sql`exists (select 1 from product_variants v where v.product_id = ${outerId(products)} and (v.sku ilike ${`%${term}%`} or v.ean = ${term}))`,
      )!,
    );
  }
  if (q.category) {
    const ids = await categoryIds(tx, q.category);
    if (ids.length === 0) return paged([], 0, q);
    where.push(inArray(products.categoryId, ids));
  }
  if (q.brand) where.push(inArray(products.brand, q.brand.split(',')));
  if (q.attr) {
    for (const pair of q.attr.split(',')) {
      const [code, value] = pair.split(':');
      if (!code || !value) continue;
      where.push(sql`exists (
        select 1 from product_variants v
        join attribute_values av on av.variant_id = v.id
        join attributes a on a.id = av.attribute_id
        where v.product_id = ${products.id} and a.code = ${code} and av.value = ${value})`);
    }
  }
  if (q.inStock) {
    where.push(sql`exists (select 1 from product_variants v join stock_levels s on s.variant_id = v.id
      where v.product_id = ${products.id} and s.on_hand - s.reserved > 0)`);
  }
  const order =
    q.sort === 'name'
      ? asc(products.name)
      : q.sort === '-name'
        ? desc(products.name)
        : q.sort === 'newest'
          ? desc(products.createdAt)
          : asc(products.name);

  const cond = where.length ? and(...where) : undefined;
  const [{ total } = { total: 0 }] = await tx
    .select({ total: sql<number>`count(*)` })
    .from(products)
    .where(cond);
  const rows = await tx
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      brand: products.brand,
      isActive: products.isActive,
      categoryId: products.categoryId,
      categoryName: categories.name,
      vatRate: products.vatRate,
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(cond)
    .orderBy(order)
    .limit(q.pageSize)
    .offset(offset(q));

  const ids = rows.map((r) => r.id);
  const variants = ids.length
    ? await tx
        .select({
          id: productVariants.id,
          productId: productVariants.productId,
          sku: productVariants.sku,
          name: productVariants.name,
          baseUnit: productVariants.baseUnit,
          onHand: stockLevels.onHand,
          reserved: stockLevels.reserved,
          minQty: packagingUnits.minOrderQuantity,
          perUnit: packagingUnits.quantityPerUnit,
          unitName: packagingUnits.unitName,
        })
        .from(productVariants)
        .leftJoin(stockLevels, eq(stockLevels.variantId, productVariants.id))
        .leftJoin(packagingUnits, eq(packagingUnits.variantId, productVariants.id))
        .where(and(inArray(productVariants.productId, ids), eq(productVariants.isActive, true)))
        .orderBy(asc(productVariants.sku))
    : [];
  const images = ids.length
    ? await tx
        .select({ productId: productMedia.productId, url: productMedia.url, alt: productMedia.alt })
        .from(productMedia)
        .where(
          and(
            inArray(productMedia.productId, ids),
            eq(productMedia.kind, 'image'),
            eq(productMedia.sortOrder, 0),
          ),
        )
    : [];
  const prices = await priceVariants(
    tx,
    companyId,
    variants.map((v) => ({ variantId: v.id, quantity: Math.max(v.minQty ?? 1, v.perUnit ?? 1) })),
  );

  const items = rows.map((p) => {
    const vs = variants.filter((v) => v.productId === p.id);
    const priced = vs.map((v) => prices.get(v.id)).filter((x) => x != null);
    const from = priced.sort((a, b) => a.unitPriceCents - b.unitPriceCents)[0] ?? null;
    const available = vs.reduce((s, v) => s + Math.max(0, (v.onHand ?? 0) - (v.reserved ?? 0)), 0);
    return {
      ...p,
      image: images.find((i) => i.productId === p.id) ?? null,
      variantCount: vs.length,
      defaultVariant: vs[0]
        ? {
            id: vs[0].id,
            sku: vs[0].sku,
            baseUnit: vs[0].baseUnit,
            minOrderQuantity: vs[0].minQty ?? 1,
            quantityPerUnit: vs[0].perUnit ?? 1,
            unitName: vs[0].unitName ?? 'Stück',
          }
        : null,
      fromPrice: from
        ? {
            unitPriceCents: from.unitPriceCents,
            basePriceCents: from.basePriceCents,
            source: from.source,
            label: from.label,
          }
        : null,
      available,
    };
  });
  return paged(items, Number(total), q);
}

export async function productDetail(
  tx: DbOrTx,
  companyId: string | null,
  slugOrId: string,
  includeInactive = false,
) {
  const isUuid = /^[0-9a-f-]{36}$/i.test(slugOrId);
  const [p] = await tx
    .select({ product: products, category: categories })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(isUuid ? eq(products.id, slugOrId) : eq(products.slug, slugOrId));
  if (!p || (!p.product.isActive && !includeInactive)) throw notFound('Produkt');

  const variants = await tx
    .select({ variant: productVariants, pack: packagingUnits, stock: stockLevels })
    .from(productVariants)
    .leftJoin(packagingUnits, eq(packagingUnits.variantId, productVariants.id))
    .leftJoin(stockLevels, eq(stockLevels.variantId, productVariants.id))
    .where(
      and(
        eq(productVariants.productId, p.product.id),
        includeInactive ? undefined : eq(productVariants.isActive, true),
      ),
    )
    .orderBy(asc(productVariants.sku));
  const vIds = variants.map((v) => v.variant.id);
  const attrs = vIds.length
    ? await tx
        .select({
          variantId: attributeValues.variantId,
          code: attributes.code,
          name: attributes.name,
          unit: attributes.unit,
          value: attributeValues.value,
        })
        .from(attributeValues)
        .innerJoin(attributes, eq(attributes.id, attributeValues.attributeId))
        .where(inArray(attributeValues.variantId, vIds))
    : [];
  const prices = await priceVariants(
    tx,
    companyId,
    variants.map((v) => ({
      variantId: v.variant.id,
      quantity: Math.max(v.pack?.minOrderQuantity ?? 1, v.pack?.quantityPerUnit ?? 1),
    })),
  );
  const media = await tx
    .select()
    .from(productMedia)
    .where(eq(productMedia.productId, p.product.id))
    .orderBy(asc(productMedia.sortOrder));
  const rel = await tx
    .select({
      type: productRelations.type,
      id: products.id,
      slug: products.slug,
      name: products.name,
      brand: products.brand,
    })
    .from(productRelations)
    .innerJoin(products, eq(products.id, productRelations.relatedProductId))
    .where(and(eq(productRelations.productId, p.product.id), eq(products.isActive, true)));

  const breadcrumb = await tx.execute<{ id: string; slug: string; name: string; depth: number }>(sql`
    with recursive up as (
      select id, slug, name, parent_id, 0 as depth from categories where id = ${p.category.id}
      union all
      select c.id, c.slug, c.name, c.parent_id, up.depth + 1 from categories c join up on c.id = up.parent_id
    ) select id, slug, name, depth from up order by depth desc`);

  return {
    ...p.product,
    category: p.category,
    breadcrumb: breadcrumb.rows,
    media,
    related: rel,
    variants: variants.map((v) => {
      const price = prices.get(v.variant.id) ?? null;
      const minQ = Math.max(v.pack?.minOrderQuantity ?? 1, v.pack?.quantityPerUnit ?? 1);
      return {
        ...v.variant,
        packaging: v.pack ?? { unitName: 'Stück', quantityPerUnit: 1, minOrderQuantity: 1 },
        stock: {
          available: Math.max(0, (v.stock?.onHand ?? 0) - (v.stock?.reserved ?? 0)),
          onHand: v.stock?.onHand ?? 0,
          restockDate: v.stock?.restockDate ?? null,
        },
        attributes: attrs.filter((a) => a.variantId === v.variant.id).map(({ variantId: _v, ...a }) => a),
        price: price && {
          unitPriceCents: price.unitPriceCents,
          basePriceCents: price.basePriceCents,
          source: price.source,
          label: price.label,
          tiers: price.tiers.sort((a, b) => a.minQuantity - b.minQuantity),
          nextTier: nextTier(price.tiers, minQ),
        },
      };
    }),
  };
}

export async function categoryTree(tx: DbOrTx) {
  const cats = await tx.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.name));
  const counts = await tx
    .select({ categoryId: products.categoryId, n: sql<number>`count(*)` })
    .from(products)
    .where(eq(products.isActive, true))
    .groupBy(products.categoryId);
  const countMap = new Map(counts.map((c) => [c.categoryId, Number(c.n)]));
  type Node = (typeof cats)[number] & { productCount: number; children: Node[] };
  const nodes = new Map<string, Node>(
    cats.map((c) => [c.id, { ...c, productCount: countMap.get(c.id) ?? 0, children: [] }]),
  );
  const roots: Node[] = [];
  for (const n of nodes.values()) {
    if (n.parentId && nodes.has(n.parentId)) nodes.get(n.parentId)!.children.push(n);
    else roots.push(n);
  }
  const total = (n: Node): number =>
    (n.productCount += n.children.reduce((s, c) => s + total(c), 0)) && n.productCount;
  for (const r of roots) total(r);
  return roots;
}

export async function facets(tx: DbOrTx, categorySlug?: string) {
  const ids = categorySlug ? await categoryIds(tx, categorySlug) : null;
  const scope = ids ? (ids.length ? inArray(products.categoryId, ids) : sql`false`) : undefined;
  const brands = await tx
    .select({ brand: products.brand, n: sql<number>`count(*)` })
    .from(products)
    .where(and(eq(products.isActive, true), scope, sql`${products.brand} is not null`))
    .groupBy(products.brand)
    .orderBy(asc(products.brand));
  const attrs = await tx
    .select({
      code: attributes.code,
      name: attributes.name,
      unit: attributes.unit,
      value: attributeValues.value,
      n: sql<number>`count(distinct ${products.id})`,
    })
    .from(attributeValues)
    .innerJoin(attributes, eq(attributes.id, attributeValues.attributeId))
    .innerJoin(productVariants, eq(productVariants.id, attributeValues.variantId))
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(and(eq(attributes.isFilterable, true), eq(products.isActive, true), scope))
    .groupBy(attributes.code, attributes.name, attributes.unit, attributeValues.value)
    .orderBy(asc(attributes.name), asc(attributeValues.value));
  const grouped = new Map<
    string,
    { code: string; name: string; unit: string | null; values: { value: string; count: number }[] }
  >();
  for (const a of attrs) {
    if (!grouped.has(a.code)) grouped.set(a.code, { code: a.code, name: a.name, unit: a.unit, values: [] });
    grouped.get(a.code)!.values.push({ value: a.value, count: Number(a.n) });
  }
  return {
    brands: brands.map((b) => ({ value: b.brand!, count: Number(b.n) })),
    attributes: [...grouped.values()],
  };
}

/** Schnellsuche nach Artikelnummer/Name für Schnellbestellung */
export async function searchVariants(tx: DbOrTx, companyId: string | null, term: string, limit = 10) {
  const rows = await tx
    .select({
      id: productVariants.id,
      sku: productVariants.sku,
      name: productVariants.name,
      productName: products.name,
      productSlug: products.slug,
      baseUnit: productVariants.baseUnit,
      minOrderQuantity: packagingUnits.minOrderQuantity,
      quantityPerUnit: packagingUnits.quantityPerUnit,
      unitName: packagingUnits.unitName,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .leftJoin(packagingUnits, eq(packagingUnits.variantId, productVariants.id))
    .where(
      and(
        eq(productVariants.isActive, true),
        eq(products.isActive, true),
        or(
          ilike(productVariants.sku, `${term}%`),
          ilike(products.name, `%${term}%`),
          eq(productVariants.ean, term),
        ),
      ),
    )
    .orderBy(asc(productVariants.sku))
    .limit(limit);
  const prices = await priceVariants(
    tx,
    companyId,
    rows.map((r) => ({
      variantId: r.id,
      quantity: Math.max(r.minOrderQuantity ?? 1, r.quantityPerUnit ?? 1),
    })),
  );
  return rows.map((r) => ({ ...r, unitPriceCents: prices.get(r.id)?.unitPriceCents ?? null }));
}
