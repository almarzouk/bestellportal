import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { relationType } from './enums.js';
import { companies, priceLists } from './users.js';

const ts = () => timestamp({ withTimezone: true, mode: 'date' });

export const categories = pgTable(
  'categories',
  {
    id: uuid().primaryKey().defaultRandom(),
    parentId: uuid().references((): AnyPgColumn => categories.id),
    slug: text().notNull().unique(),
    name: text().notNull(),
    description: text(),
    sortOrder: integer().notNull().default(0),
  },
  (t) => [index('categories_parent_idx').on(t.parentId)],
);

export const products = pgTable(
  'products',
  {
    id: uuid().primaryKey().defaultRandom(),
    categoryId: uuid()
      .notNull()
      .references(() => categories.id),
    slug: text().notNull().unique(),
    name: text().notNull(),
    brand: text(),
    description: text().notNull().default(''),
    /** Umsatzsteuersatz in Prozent (19 oder 7) */
    vatRate: integer().notNull().default(19),
    isActive: boolean().notNull().default(true),
    createdAt: ts().notNull().defaultNow(),
    updatedAt: ts().notNull().defaultNow(),
  },
  (t) => [
    index('products_category_idx').on(t.categoryId),
    index('products_search_idx').using(
      'gin',
      sql`to_tsvector('german', ${t.name} || ' ' || coalesce(${t.brand}, '') || ' ' || ${t.description})`,
    ),
  ],
);

export const productVariants = pgTable(
  'product_variants',
  {
    id: uuid().primaryKey().defaultRandom(),
    productId: uuid()
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    sku: text().notNull().unique(),
    name: text().notNull(),
    ean: text(),
    /** Basiseinheit, z. B. "Stück", "Liter", "kg" */
    baseUnit: text().notNull().default('Stück'),
    weightGrams: integer(),
    isActive: boolean().notNull().default(true),
  },
  (t) => [index('variants_product_idx').on(t.productId)],
);

export const attributes = pgTable('attributes', {
  id: uuid().primaryKey().defaultRandom(),
  code: text().notNull().unique(),
  name: text().notNull(),
  unit: text(),
  isFilterable: boolean().notNull().default(true),
});

export const attributeValues = pgTable(
  'attribute_values',
  {
    variantId: uuid()
      .notNull()
      .references(() => productVariants.id, { onDelete: 'cascade' }),
    attributeId: uuid()
      .notNull()
      .references(() => attributes.id, { onDelete: 'cascade' }),
    value: text().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.variantId, t.attributeId] }),
    index('attr_values_attr_value_idx').on(t.attributeId, t.value),
  ],
);

export const productMedia = pgTable(
  'product_media',
  {
    id: uuid().primaryKey().defaultRandom(),
    productId: uuid()
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    kind: text().notNull().default('image'), // image | datasheet
    url: text().notNull(),
    alt: text().notNull().default(''),
    sortOrder: integer().notNull().default(0),
  },
  (t) => [index('media_product_idx').on(t.productId)],
);

/** Verpackungseinheit (VPE): Bestellmengen werden auf Vielfache gerundet */
export const packagingUnits = pgTable('packaging_units', {
  variantId: uuid()
    .primaryKey()
    .references(() => productVariants.id, { onDelete: 'cascade' }),
  unitName: text().notNull().default('Karton'),
  quantityPerUnit: integer().notNull().default(1),
  minOrderQuantity: integer().notNull().default(1),
});

export const productRelations = pgTable(
  'product_relations',
  {
    productId: uuid()
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    relatedProductId: uuid()
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    type: relationType().notNull(),
  },
  (t) => [primaryKey({ columns: [t.productId, t.relatedProductId, t.type] })],
);

export const stockLevels = pgTable('stock_levels', {
  variantId: uuid()
    .primaryKey()
    .references(() => productVariants.id, { onDelete: 'cascade' }),
  onHand: integer().notNull().default(0),
  reserved: integer().notNull().default(0),
  restockDate: date({ mode: 'string' }),
  updatedAt: ts().notNull().defaultNow(),
});

// ---------------------------------------------------------------- Preise

export const priceListItems = pgTable(
  'price_list_items',
  {
    priceListId: uuid()
      .notNull()
      .references(() => priceLists.id, { onDelete: 'cascade' }),
    variantId: uuid()
      .notNull()
      .references(() => productVariants.id, { onDelete: 'cascade' }),
    /** Nettopreis pro Basiseinheit in Cent */
    priceCents: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.priceListId, t.variantId] })],
);

export const customerPrices = pgTable(
  'customer_prices',
  {
    companyId: uuid()
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    variantId: uuid()
      .notNull()
      .references(() => productVariants.id, { onDelete: 'cascade' }),
    priceCents: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.variantId] })],
);

/** Staffelpreise; companyId leer = gilt für alle Kunden der Preisliste */
export const tierPrices = pgTable(
  'tier_prices',
  {
    id: uuid().primaryKey().defaultRandom(),
    variantId: uuid()
      .notNull()
      .references(() => productVariants.id, { onDelete: 'cascade' }),
    priceListId: uuid().references(() => priceLists.id, { onDelete: 'cascade' }),
    minQuantity: integer().notNull(),
    priceCents: integer().notNull(),
  },
  (t) => [index('tier_prices_variant_idx').on(t.variantId)],
);

export const contractPrices = pgTable(
  'contract_prices',
  {
    id: uuid().primaryKey().defaultRandom(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    variantId: uuid()
      .notNull()
      .references(() => productVariants.id, { onDelete: 'cascade' }),
    contractNumber: text().notNull(),
    priceCents: integer().notNull(),
    validFrom: date({ mode: 'string' }).notNull(),
    validTo: date({ mode: 'string' }).notNull(),
  },
  (t) => [index('contract_prices_company_variant_idx').on(t.companyId, t.variantId)],
);

/** Befristete Aktionen auf eine Variante oder eine ganze Kategorie */
export const promotions = pgTable('promotions', {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  variantId: uuid().references(() => productVariants.id, { onDelete: 'cascade' }),
  categoryId: uuid().references(() => categories.id, { onDelete: 'cascade' }),
  discountPercent: integer(),
  fixedPriceCents: integer(),
  validFrom: ts().notNull(),
  validTo: ts().notNull(),
  isActive: boolean().notNull().default(true),
  createdAt: ts().notNull().defaultNow(),
});
