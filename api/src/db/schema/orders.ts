import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  approvalStatus,
  backorderStatus,
  creditTxType,
  invoiceStatus,
  orderStatus,
  paymentMethod,
  quoteRequestStatus,
  quoteStatus,
  returnReason,
  returnStatus,
  shipmentStatus,
} from './enums.js';
import { productVariants } from './catalog.js';
import { addresses, companies, costCenters, users } from './users.js';

const ts = () => timestamp({ withTimezone: true, mode: 'date' });

export const carts = pgTable('carts', {
  id: uuid().primaryKey().defaultRandom(),
  userId: uuid()
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  companyId: uuid()
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  /** gesetzt, wenn der Außendienst im Namen des Kunden bestellt */
  onBehalfOfUserId: uuid().references(() => users.id),
  updatedAt: ts().notNull().defaultNow(),
  reminderSentAt: ts(),
});

export const cartItems = pgTable(
  'cart_items',
  {
    id: uuid().primaryKey().defaultRandom(),
    cartId: uuid()
      .notNull()
      .references(() => carts.id, { onDelete: 'cascade' }),
    variantId: uuid()
      .notNull()
      .references(() => productVariants.id),
    quantity: integer().notNull(),
    addedAt: ts().notNull().defaultNow(),
  },
  (t) => [uniqueIndex('cart_items_cart_variant_uq').on(t.cartId, t.variantId)],
);

export const orderTemplates = pgTable(
  'order_templates',
  {
    id: uuid().primaryKey().defaultRandom(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    createdById: uuid()
      .notNull()
      .references(() => users.id),
    name: text().notNull(),
    isShared: boolean().notNull().default(true),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [index('order_templates_company_idx').on(t.companyId)],
);

export const orderTemplateItems = pgTable('order_template_items', {
  id: uuid().primaryKey().defaultRandom(),
  templateId: uuid()
    .notNull()
    .references(() => orderTemplates.id, { onDelete: 'cascade' }),
  variantId: uuid()
    .notNull()
    .references(() => productVariants.id),
  quantity: integer().notNull(),
});

export const orders = pgTable(
  'orders',
  {
    id: uuid().primaryKey().defaultRandom(),
    orderNumber: text().notNull().unique(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    placedById: uuid()
      .notNull()
      .references(() => users.id),
    /** Außendienstler, der die Bestellung im Namen des Kunden erfasst hat */
    placedByRepId: uuid().references(() => users.id),
    status: orderStatus().notNull(),
    paymentMethod: paymentMethod().notNull().default('invoice'),
    customerReference: text(),
    costCenterId: uuid().references(() => costCenters.id),
    shippingAddressId: uuid().references(() => addresses.id),
    billingAddressId: uuid().references(() => addresses.id),
    /** Adressen werden zum Bestellzeitpunkt eingefroren */
    shippingAddress: jsonb().$type<Record<string, string>>().notNull(),
    billingAddress: jsonb().$type<Record<string, string>>().notNull(),
    requestedDeliveryDate: date({ mode: 'string' }),
    note: text(),
    netCents: integer().notNull(),
    vatCents: integer().notNull(),
    grossCents: integer().notNull(),
    agbAcceptedAt: ts().notNull(),
    quoteId: uuid(),
    erpReference: text(),
    exportedAt: ts(),
    createdAt: ts().notNull().defaultNow(),
    updatedAt: ts().notNull().defaultNow(),
  },
  (t) => [
    index('orders_company_created_idx').on(t.companyId, t.createdAt),
    index('orders_status_idx').on(t.status),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: uuid().primaryKey().defaultRandom(),
    orderId: uuid()
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    position: integer().notNull(),
    variantId: uuid()
      .notNull()
      .references(() => productVariants.id),
    sku: text().notNull(),
    name: text().notNull(),
    quantity: integer().notNull(),
    shippedQuantity: integer().notNull().default(0),
    /** Preis zum Zeitpunkt der Bestellung – wird später nie neu berechnet */
    unitPriceCents: integer().notNull(),
    priceSource: text().notNull(),
    vatRate: integer().notNull(),
    lineNetCents: integer().notNull(),
  },
  (t) => [index('order_items_order_idx').on(t.orderId), index('order_items_variant_idx').on(t.variantId)],
);

export const orderStatusHistory = pgTable(
  'order_status_history',
  {
    id: uuid().primaryKey().defaultRandom(),
    orderId: uuid()
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    fromStatus: orderStatus(),
    toStatus: orderStatus().notNull(),
    actorId: uuid().references(() => users.id),
    comment: text(),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [index('osh_order_idx').on(t.orderId)],
);

/** Freigaberegeln pro Kunde: Bestellwert, Kostenstelle, Budget */
export const approvalRules = pgTable('approval_rules', {
  id: uuid().primaryKey().defaultRandom(),
  companyId: uuid()
    .notNull()
    .references(() => companies.id, { onDelete: 'cascade' }),
  name: text().notNull(),
  /** null = gilt für alle Kostenstellen */
  costCenterId: uuid().references(() => costCenters.id, { onDelete: 'cascade' }),
  minOrderCents: integer(),
  whenBudgetExceeded: boolean().notNull().default(false),
  approverUserId: uuid().references(() => users.id),
  isActive: boolean().notNull().default(true),
});

export const approvalRequests = pgTable(
  'approval_requests',
  {
    id: uuid().primaryKey().defaultRandom(),
    orderId: uuid()
      .notNull()
      .unique()
      .references(() => orders.id, { onDelete: 'cascade' }),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    requestedById: uuid()
      .notNull()
      .references(() => users.id),
    ruleId: uuid().references(() => approvalRules.id),
    reasons: jsonb().$type<string[]>().notNull(),
    status: approvalStatus().notNull().default('pending'),
    decidedById: uuid().references(() => users.id),
    decidedAt: ts(),
    comment: text(),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [index('approval_requests_company_status_idx').on(t.companyId, t.status)],
);

// ---------------------------------------------------------------- Angebote

export const quoteRequests = pgTable(
  'quote_requests',
  {
    id: uuid().primaryKey().defaultRandom(),
    requestNumber: text().notNull().unique(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    requestedById: uuid()
      .notNull()
      .references(() => users.id),
    message: text(),
    status: quoteRequestStatus().notNull().default('open'),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [index('quote_requests_company_idx').on(t.companyId)],
);

export const quoteRequestItems = pgTable('quote_request_items', {
  id: uuid().primaryKey().defaultRandom(),
  quoteRequestId: uuid()
    .notNull()
    .references(() => quoteRequests.id, { onDelete: 'cascade' }),
  variantId: uuid()
    .notNull()
    .references(() => productVariants.id),
  quantity: integer().notNull(),
  targetPriceCents: integer(),
});

export const quotes = pgTable(
  'quotes',
  {
    id: uuid().primaryKey().defaultRandom(),
    quoteNumber: text().notNull().unique(),
    quoteRequestId: uuid().references(() => quoteRequests.id),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    createdById: uuid()
      .notNull()
      .references(() => users.id),
    status: quoteStatus().notNull().default('sent'),
    validUntil: date({ mode: 'string' }).notNull(),
    note: text(),
    netCents: integer().notNull(),
    acceptedAt: ts(),
    orderId: uuid(),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [index('quotes_company_idx').on(t.companyId)],
);

export const quoteItems = pgTable('quote_items', {
  id: uuid().primaryKey().defaultRandom(),
  quoteId: uuid()
    .notNull()
    .references(() => quotes.id, { onDelete: 'cascade' }),
  variantId: uuid()
    .notNull()
    .references(() => productVariants.id),
  quantity: integer().notNull(),
  unitPriceCents: integer().notNull(),
});

// ---------------------------------------------------------------- Versand & Finanzen

export const shipments = pgTable(
  'shipments',
  {
    id: uuid().primaryKey().defaultRandom(),
    shipmentNumber: text().notNull().unique(),
    orderId: uuid()
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    carrier: text().notNull(),
    trackingNumber: text(),
    status: shipmentStatus().notNull().default('prepared'),
    shippedAt: ts(),
    deliveredAt: ts(),
    createdById: uuid().references(() => users.id),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [index('shipments_order_idx').on(t.orderId)],
);

export const shipmentItems = pgTable('shipment_items', {
  id: uuid().primaryKey().defaultRandom(),
  shipmentId: uuid()
    .notNull()
    .references(() => shipments.id, { onDelete: 'cascade' }),
  orderItemId: uuid()
    .notNull()
    .references(() => orderItems.id, { onDelete: 'cascade' }),
  quantity: integer().notNull(),
});

export const backorders = pgTable(
  'backorders',
  {
    id: uuid().primaryKey().defaultRandom(),
    orderItemId: uuid()
      .notNull()
      .references(() => orderItems.id, { onDelete: 'cascade' }),
    quantity: integer().notNull(),
    expectedDate: date({ mode: 'string' }),
    status: backorderStatus().notNull().default('open'),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [index('backorders_item_idx').on(t.orderItemId)],
);

export const invoices = pgTable(
  'invoices',
  {
    id: uuid().primaryKey().defaultRandom(),
    invoiceNumber: text().notNull().unique(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    orderId: uuid()
      .notNull()
      .references(() => orders.id),
    shipmentId: uuid().references(() => shipments.id),
    status: invoiceStatus().notNull().default('open'),
    issueDate: date({ mode: 'string' }).notNull(),
    dueDate: date({ mode: 'string' }).notNull(),
    netCents: integer().notNull(),
    vatCents: integer().notNull(),
    grossCents: integer().notNull(),
    paidAt: ts(),
    billingAddress: jsonb().$type<Record<string, string>>().notNull(),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [index('invoices_company_idx').on(t.companyId, t.status)],
);

export const invoiceItems = pgTable('invoice_items', {
  id: uuid().primaryKey().defaultRandom(),
  invoiceId: uuid()
    .notNull()
    .references(() => invoices.id, { onDelete: 'cascade' }),
  orderItemId: uuid().references(() => orderItems.id),
  sku: text().notNull(),
  name: text().notNull(),
  quantity: integer().notNull(),
  unitPriceCents: integer().notNull(),
  vatRate: integer().notNull(),
  lineNetCents: integer().notNull(),
});

export const creditAccounts = pgTable('credit_accounts', {
  companyId: uuid()
    .primaryKey()
    .references(() => companies.id, { onDelete: 'cascade' }),
  limitCents: integer().notNull(),
  /** offene Bestellungen + offene Rechnungen (brutto) */
  usedCents: integer().notNull().default(0),
  updatedAt: ts().notNull().defaultNow(),
});

export const creditTransactions = pgTable(
  'credit_transactions',
  {
    id: uuid().primaryKey().defaultRandom(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    type: creditTxType().notNull(),
    amountCents: integer().notNull(),
    reference: text().notNull(),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [index('credit_tx_company_idx').on(t.companyId, t.createdAt)],
);

// ---------------------------------------------------------------- Retouren

export const returnRequests = pgTable(
  'return_requests',
  {
    id: uuid().primaryKey().defaultRandom(),
    returnNumber: text().notNull().unique(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    orderId: uuid()
      .notNull()
      .references(() => orders.id),
    requestedById: uuid()
      .notNull()
      .references(() => users.id),
    reason: returnReason().notNull(),
    description: text().notNull(),
    photoUrls: jsonb().$type<string[]>().notNull().default([]),
    status: returnStatus().notNull().default('requested'),
    decidedById: uuid().references(() => users.id),
    decisionNote: text(),
    decidedAt: ts(),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [index('returns_company_idx').on(t.companyId)],
);

export const returnItems = pgTable('return_items', {
  id: uuid().primaryKey().defaultRandom(),
  returnRequestId: uuid()
    .notNull()
    .references(() => returnRequests.id, { onDelete: 'cascade' }),
  orderItemId: uuid()
    .notNull()
    .references(() => orderItems.id),
  quantity: integer().notNull(),
});

export const creditNotes = pgTable('credit_notes', {
  id: uuid().primaryKey().defaultRandom(),
  creditNoteNumber: text().notNull().unique(),
  companyId: uuid()
    .notNull()
    .references(() => companies.id),
  returnRequestId: uuid()
    .notNull()
    .unique()
    .references(() => returnRequests.id),
  invoiceId: uuid().references(() => invoices.id),
  netCents: integer().notNull(),
  vatCents: integer().notNull(),
  grossCents: integer().notNull(),
  issueDate: date({ mode: 'string' }).notNull(),
  createdAt: ts().notNull().defaultNow(),
});
