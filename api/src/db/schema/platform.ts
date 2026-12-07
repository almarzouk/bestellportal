import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { deliveryStatus, importKind, importStatus } from './enums.js';
import { companies, users } from './users.js';

const ts = () => timestamp({ withTimezone: true, mode: 'date' });

export const apiKeys = pgTable('api_keys', {
  id: uuid().primaryKey().defaultRandom(),
  name: text().notNull(),
  prefix: text().notNull(),
  keyHash: text().notNull().unique(),
  /** z. B. products:write, prices:write, stock:write, orders:read, orders:write */
  scopes: jsonb().$type<string[]>().notNull(),
  createdById: uuid().references(() => users.id),
  lastUsedAt: ts(),
  revokedAt: ts(),
  createdAt: ts().notNull().defaultNow(),
});

export const webhookEndpoints = pgTable('webhook_endpoints', {
  id: uuid().primaryKey().defaultRandom(),
  url: text().notNull(),
  description: text(),
  events: jsonb().$type<string[]>().notNull(),
  secret: text().notNull(),
  isActive: boolean().notNull().default(true),
  createdAt: ts().notNull().defaultNow(),
});

export const webhookDeliveries = pgTable(
  'webhook_deliveries',
  {
    id: uuid().primaryKey().defaultRandom(),
    endpointId: uuid()
      .notNull()
      .references(() => webhookEndpoints.id, { onDelete: 'cascade' }),
    event: text().notNull(),
    payload: jsonb().notNull(),
    status: deliveryStatus().notNull().default('pending'),
    attempts: integer().notNull().default(0),
    nextAttemptAt: ts(),
    lastStatusCode: integer(),
    lastError: text(),
    deliveredAt: ts(),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [index('webhook_deliveries_due_idx').on(t.status, t.nextAttemptAt)],
);

export const importJobs = pgTable('import_jobs', {
  id: uuid().primaryKey().defaultRandom(),
  kind: importKind().notNull(),
  status: importStatus().notNull().default('queued'),
  fileName: text().notNull(),
  source: text().notNull().default('upload'), // upload | api | erp
  totalRows: integer().notNull().default(0),
  processedRows: integer().notNull().default(0),
  errorRows: integer().notNull().default(0),
  errors: jsonb().$type<{ row: number; message: string }[]>().notNull().default([]),
  createdById: uuid().references(() => users.id),
  createdAt: ts().notNull().defaultNow(),
  finishedAt: ts(),
});

export const visitNotes = pgTable(
  'visit_notes',
  {
    id: uuid().primaryKey().defaultRandom(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    repId: uuid()
      .notNull()
      .references(() => users.id),
    visitedAt: ts().notNull(),
    subject: text().notNull(),
    body: text().notNull(),
    followUpDate: timestamp({ withTimezone: true, mode: 'date' }),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [index('visit_notes_company_idx').on(t.companyId)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text().notNull(),
    title: text().notNull(),
    body: text().notNull(),
    link: text(),
    readAt: ts(),
    emailedAt: ts(),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [index('notifications_user_idx').on(t.userId, t.createdAt)],
);

export const auditEvents = pgTable(
  'audit_events',
  {
    id: uuid().primaryKey().defaultRandom(),
    actorId: uuid().references(() => users.id, { onDelete: 'set null' }),
    actorLabel: text().notNull(),
    companyId: uuid().references(() => companies.id, { onDelete: 'set null' }),
    action: text().notNull(),
    entityType: text().notNull(),
    entityId: text(),
    details: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    ip: text(),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [index('audit_created_idx').on(t.createdAt), index('audit_entity_idx').on(t.entityType, t.entityId)],
);

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: uuid().primaryKey().defaultRandom(),
    key: text().notNull(),
    userId: uuid().notNull(),
    route: text().notNull(),
    requestHash: text().notNull(),
    responseStatus: integer(),
    responseBody: jsonb(),
    createdAt: ts().notNull().defaultNow(),
  },
  (t) => [uniqueIndex('idempotency_uq').on(t.userId, t.route, t.key)],
);

/** fortlaufende Belegnummern je Präfix und Jahr (GoBD-konform lückenlos) */
export const numberSequences = pgTable('number_sequences', {
  key: text().primaryKey(),
  value: integer().notNull().default(0),
});
