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
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { addressType, companyRole, companyStatus, staffRole, userKind } from './enums.js';

const ts = () => timestamp({ withTimezone: true, mode: 'date' });

export const paymentTerms = pgTable('payment_terms', {
  id: uuid().primaryKey().defaultRandom(),
  code: text().notNull().unique(),
  label: text().notNull(),
  netDays: integer().notNull(),
  discountPercent: integer().notNull().default(0),
  discountDays: integer().notNull().default(0),
});

export const priceLists = pgTable('price_lists', {
  id: uuid().primaryKey().defaultRandom(),
  code: text().notNull().unique(),
  name: text().notNull(),
  isDefault: boolean().notNull().default(false),
  createdAt: ts().notNull().defaultNow(),
});

export const companies = pgTable(
  'companies',
  {
    id: uuid().primaryKey().defaultRandom(),
    customerNumber: text().notNull().unique(),
    name: text().notNull(),
    legalForm: text(),
    vatId: text().notNull(),
    commercialRegister: text(),
    industry: text(),
    email: text().notNull(),
    phone: text(),
    status: companyStatus().notNull().default('pending'),
    priceListId: uuid().references(() => priceLists.id),
    paymentTermId: uuid().references(() => paymentTerms.id),
    requireApprovalAboveCents: integer(),
    notes: text(),
    createdAt: ts().notNull().defaultNow(),
    activatedAt: ts(),
  },
  (t) => [index('companies_name_idx').on(t.name)],
);

export const users = pgTable(
  'users',
  {
    id: uuid().primaryKey().defaultRandom(),
    email: text().notNull(),
    passwordHash: text().notNull(),
    firstName: text().notNull(),
    lastName: text().notNull(),
    phone: text(),
    kind: userKind().notNull(),
    locale: text().notNull().default('de'),
    isActive: boolean().notNull().default(true),
    /** Demo-Konten sind im Backend schreibgeschützt */
    isDemo: boolean().notNull().default(false),
    failedLogins: integer().notNull().default(0),
    lockedUntil: ts(),
    lastLoginAt: ts(),
    /** Einladung: Hash des Einmal-Tokens zum Setzen des Passworts */
    inviteTokenHash: text(),
    inviteExpiresAt: ts(),
    createdAt: ts().notNull().defaultNow(),
    deletedAt: ts(),
  },
  (t) => [uniqueIndex('users_email_uq').on(sql`lower(${t.email})`)],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    family: uuid().notNull(),
    tokenHash: text().notNull().unique(),
    expiresAt: ts().notNull(),
    usedAt: ts(),
    revokedAt: ts(),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [index('refresh_tokens_user_idx').on(t.userId)],
);

export const staffRoles = pgTable(
  'staff_roles',
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: staffRole().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.role] })],
);

export const costCenters = pgTable(
  'cost_centers',
  {
    id: uuid().primaryKey().defaultRandom(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    code: text().notNull(),
    name: text().notNull(),
    isActive: boolean().notNull().default(true),
  },
  (t) => [uniqueIndex('cost_centers_company_code_uq').on(t.companyId, t.code)],
);

export const companyUsers = pgTable(
  'company_users',
  {
    userId: uuid()
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    companyId: uuid()
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    role: companyRole().notNull(),
    defaultCostCenterId: uuid().references(() => costCenters.id),
    /** Bestelllimit pro Bestellung (netto, Cent); darüber ist eine Freigabe nötig */
    orderLimitCents: integer(),
    jobTitle: text(),
  },
  (t) => [index('company_users_company_idx').on(t.companyId)],
);

export const addresses = pgTable(
  'addresses',
  {
    id: uuid().primaryKey().defaultRandom(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    type: addressType().notNull(),
    label: text().notNull(),
    recipient: text().notNull(),
    street: text().notNull(),
    postalCode: text().notNull(),
    city: text().notNull(),
    country: text().notNull().default('DE'),
    isDefault: boolean().notNull().default(false),
    deliveryNotes: text(),
  },
  (t) => [index('addresses_company_idx').on(t.companyId)],
);

export const budgets = pgTable(
  'budgets',
  {
    id: uuid().primaryKey().defaultRandom(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    costCenterId: uuid()
      .notNull()
      .references(() => costCenters.id, { onDelete: 'cascade' }),
    /** erster Tag des Monats */
    month: date({ mode: 'string' }).notNull(),
    amountCents: integer().notNull(),
  },
  (t) => [uniqueIndex('budgets_cc_month_uq').on(t.costCenterId, t.month)],
);

export const salesRepAssignments = pgTable(
  'sales_rep_assignments',
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    companyId: uuid()
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    since: date({ mode: 'string' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.companyId] }), index('sra_company_idx').on(t.companyId)],
);
