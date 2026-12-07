import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import {
  apiKeys,
  importJobs,
  orderItems,
  orders,
  priceListItems,
  priceLists,
  productVariants,
  stockLevels,
  webhookDeliveries,
  webhookEndpoints,
} from '../../db/schema/index.js';
import { audit } from '../../lib/audit.js';
import { randomToken, sha256 } from '../../lib/auth.js';
import { idParam, route } from '../../lib/http.js';
import { offset, pageQuery, paged } from '../../lib/pagination.js';
import { notFound, unprocessable } from '../../lib/problem.js';
import { enqueue } from '../../jobs/queue.js';
import { deliverWebhook, WEBHOOK_EVENTS } from '../../services/webhook.service.js';
import { transition } from '../orders/order.service.js';
import { runImport } from './import.service.js';
import { outerId } from '../../db/sql.js';

export const integrationRouter = Router();
const ADMIN = { kind: 'staff', roles: ['admin'] } as const;
export const API_SCOPES = [
  'products:write',
  'prices:write',
  'stock:write',
  'orders:read',
  'orders:write',
] as const;

// ---------------------------------------------------------------- API-Schlüssel

route(integrationRouter, '/admin/api-keys', {
  method: 'get',
  path: '/',
  tag: 'integration',
  summary: 'API-Schlüssel (nur Präfix sichtbar)',
  access: ADMIN,
  handler: async ({ db }) =>
    db
      .select({
        id: apiKeys.id,
        name: apiKeys.name,
        prefix: apiKeys.prefix,
        scopes: apiKeys.scopes,
        lastUsedAt: apiKeys.lastUsedAt,
        revokedAt: apiKeys.revokedAt,
        createdAt: apiKeys.createdAt,
      })
      .from(apiKeys)
      .orderBy(desc(apiKeys.createdAt)),
});

route(integrationRouter, '/admin/api-keys', {
  method: 'post',
  path: '/',
  tag: 'integration',
  summary: 'API-Schlüssel erzeugen – der Klartext wird nur einmal angezeigt',
  access: ADMIN,
  status: 201,
  body: z.object({ name: z.string().trim().min(2).max(60), scopes: z.array(z.enum(API_SCOPES)).min(1) }),
  handler: async ({ db, user, body, req }) => {
    const key = 'bpk_' + randomToken(24);
    const [k] = await db
      .insert(apiKeys)
      .values({
        name: body.name,
        prefix: key.slice(0, 10),
        keyHash: sha256(key),
        scopes: [...new Set(body.scopes)],
        createdById: user.userId,
      })
      .returning({ id: apiKeys.id });
    await audit(db, user, 'api_key.created', 'api_key', k!.id, { name: body.name, scopes: body.scopes }, req);
    return { id: k!.id, key };
  },
});

route(integrationRouter, '/admin/api-keys', {
  method: 'post',
  path: '/:id/revoke',
  tag: 'integration',
  summary: 'API-Schlüssel widerrufen',
  access: ADMIN,
  params: idParam,
  handler: async ({ db, user, params, req }) => {
    const r = await db
      .update(apiKeys)
      .set({ revokedAt: new Date() })
      .where(and(eq(apiKeys.id, params.id), isNull(apiKeys.revokedAt)))
      .returning({ id: apiKeys.id });
    if (r.length === 0) throw notFound('API-Schlüssel');
    await audit(db, user, 'api_key.revoked', 'api_key', params.id, {}, req);
    return { ok: true };
  },
});

// ---------------------------------------------------------------- Webhooks

const urlSchema = z
  .string()
  .url()
  .max(500)
  .refine((u) => {
    const url = new URL(u);
    if (env.NODE_ENV === 'production') {
      // SSRF-Schutz: nur HTTPS und keine internen Adressen
      if (url.protocol !== 'https:') return false;
      return !/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[?::1\]?|0\.0\.0\.0)/.test(
        url.hostname,
      );
    }
    return url.protocol === 'https:' || url.protocol === 'http:';
  }, 'Nur öffentliche HTTPS-Adressen erlaubt');

route(integrationRouter, '/admin/webhooks', {
  method: 'get',
  path: '/',
  tag: 'integration',
  summary: 'Webhook-Endpunkte mit Zustellstatistik',
  access: ADMIN,
  handler: async ({ db }) =>
    db
      .select({
        id: webhookEndpoints.id,
        url: webhookEndpoints.url,
        description: webhookEndpoints.description,
        events: webhookEndpoints.events,
        isActive: webhookEndpoints.isActive,
        createdAt: webhookEndpoints.createdAt,
        delivered: sql<number>`(select count(*) from webhook_deliveries d where d.endpoint_id = ${outerId(webhookEndpoints)} and d.status = 'success')::int`,
        failed: sql<number>`(select count(*) from webhook_deliveries d where d.endpoint_id = ${outerId(webhookEndpoints)} and d.status = 'failed')::int`,
        pending: sql<number>`(select count(*) from webhook_deliveries d where d.endpoint_id = ${outerId(webhookEndpoints)} and d.status = 'pending')::int`,
      })
      .from(webhookEndpoints)
      .orderBy(desc(webhookEndpoints.createdAt)),
});

route(integrationRouter, '/admin/webhooks', {
  method: 'get',
  path: '/events',
  tag: 'integration',
  summary: 'Verfügbare Ereignisse',
  access: ADMIN,
  handler: async () => WEBHOOK_EVENTS,
});

route(integrationRouter, '/admin/webhooks', {
  method: 'post',
  path: '/',
  tag: 'integration',
  summary: 'Webhook-Endpunkt anlegen – Signaturgeheimnis wird einmal angezeigt',
  access: ADMIN,
  status: 201,
  body: z.object({
    url: urlSchema,
    description: z.string().max(200).optional(),
    events: z.array(z.enum(WEBHOOK_EVENTS)).min(1),
  }),
  handler: async ({ db, user, body, req }) => {
    const secret = 'whsec_' + randomToken(24);
    const [w] = await db
      .insert(webhookEndpoints)
      .values({ ...body, events: [...new Set(body.events)], secret })
      .returning({ id: webhookEndpoints.id });
    await audit(db, user, 'webhook.created', 'webhook', w!.id, { url: body.url, events: body.events }, req);
    return { id: w!.id, secret };
  },
});

route(integrationRouter, '/admin/webhooks', {
  method: 'patch',
  path: '/:id',
  tag: 'integration',
  summary: 'Webhook-Endpunkt ändern oder deaktivieren',
  access: ADMIN,
  params: idParam,
  body: z.object({
    url: urlSchema.optional(),
    events: z.array(z.enum(WEBHOOK_EVENTS)).min(1).optional(),
    isActive: z.boolean().optional(),
  }),
  handler: async ({ db, params, body }) => {
    const [w] = await db
      .update(webhookEndpoints)
      .set(body)
      .where(eq(webhookEndpoints.id, params.id))
      .returning({ id: webhookEndpoints.id });
    if (!w) throw notFound('Webhook');
    return { ok: true };
  },
});

route(integrationRouter, '/admin/webhooks', {
  method: 'delete',
  path: '/:id',
  tag: 'integration',
  summary: 'Webhook-Endpunkt löschen',
  access: ADMIN,
  params: idParam,
  handler: async ({ db, params }) => {
    const r = await db
      .delete(webhookEndpoints)
      .where(eq(webhookEndpoints.id, params.id))
      .returning({ id: webhookEndpoints.id });
    if (r.length === 0) throw notFound('Webhook');
    return undefined;
  },
});

route(integrationRouter, '/admin/webhooks', {
  method: 'get',
  path: '/:id/deliveries',
  tag: 'integration',
  summary: 'Zustellprotokoll eines Endpunkts',
  access: ADMIN,
  params: idParam,
  query: pageQuery,
  handler: async ({ db, params, query }) => {
    const cond = eq(webhookDeliveries.endpointId, params.id);
    const [{ total } = { total: 0 }] = await db
      .select({ total: sql<number>`count(*)` })
      .from(webhookDeliveries)
      .where(cond);
    const rows = await db
      .select()
      .from(webhookDeliveries)
      .where(cond)
      .orderBy(desc(webhookDeliveries.createdAt))
      .limit(query.pageSize)
      .offset(offset(query));
    return paged(rows, Number(total), query);
  },
});

route(integrationRouter, '/admin/webhooks', {
  method: 'post',
  path: '/deliveries/:id/retry',
  tag: 'integration',
  summary: 'Fehlgeschlagene Zustellung erneut senden',
  access: ADMIN,
  params: idParam,
  handler: async ({ db, params }) => {
    const [d] = await db
      .update(webhookDeliveries)
      .set({ status: 'pending', nextAttemptAt: new Date() })
      .where(eq(webhookDeliveries.id, params.id))
      .returning();
    if (!d) throw notFound('Zustellung');
    await deliverWebhook(d.id);
    const [after] = await db.select().from(webhookDeliveries).where(eq(webhookDeliveries.id, d.id));
    return after;
  },
});

// ---------------------------------------------------------------- Importe

route(integrationRouter, '/admin/imports', {
  method: 'get',
  path: '/',
  tag: 'integration',
  summary: 'Importläufe',
  access: ADMIN,
  query: pageQuery,
  handler: async ({ db, query }) => {
    const [{ total } = { total: 0 }] = await db.select({ total: sql<number>`count(*)` }).from(importJobs);
    const rows = await db
      .select()
      .from(importJobs)
      .orderBy(desc(importJobs.createdAt))
      .limit(query.pageSize)
      .offset(offset(query));
    return paged(rows, Number(total), query);
  },
});

route(integrationRouter, '/admin/imports', {
  method: 'get',
  path: '/:id',
  tag: 'integration',
  summary: 'Status eines Importlaufs mit Fehlerzeilen',
  access: ADMIN,
  params: idParam,
  handler: async ({ db, params }) => {
    const [j] = await db.select().from(importJobs).where(eq(importJobs.id, params.id));
    if (!j) throw notFound('Import');
    return j;
  },
});

route(integrationRouter, '/admin/imports', {
  method: 'post',
  path: '/',
  tag: 'integration',
  summary: 'CSV-Import starten (Produkte, Preise oder Bestand) – läuft im Hintergrund',
  access: ADMIN,
  status: 202,
  body: z.object({
    kind: z.enum(['products', 'prices', 'stock']),
    fileName: z.string().max(200),
    csv: z.string().min(5).max(2_000_000),
  }),
  handler: async ({ db, user, body, req }) => {
    const lines = body.csv.split(/\r?\n/).filter((l) => l.trim()).length - 1;
    if (lines < 1) throw unprocessable('Die Datei enthält keine Datenzeilen.', 'empty-csv');
    if (lines > 20_000) throw unprocessable('Maximal 20.000 Zeilen pro Import.', 'too-many-rows');
    const [j] = await db
      .insert(importJobs)
      .values({ kind: body.kind, fileName: body.fileName, totalRows: lines, createdById: user.userId })
      .returning();
    await audit(db, user, 'import.started', 'import_job', j!.id, { kind: body.kind, rows: lines }, req);
    if (env.NODE_ENV === 'test') await runImport(j!.id, body.csv);
    else await enqueue('import', { jobId: j!.id, csv: body.csv });
    return j;
  },
});

// ---------------------------------------------------------------- ERP-Schnittstelle (API-Schlüssel)

export const erpRouter = Router();
const E = '/erp';

route(erpRouter, E, {
  method: 'get',
  path: '/orders',
  tag: 'erp',
  summary: 'ERP: eingereichte Bestellungen, die noch nicht übernommen wurden',
  access: { kind: 'apiKey', scope: 'orders:read' },
  query: z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) }),
  handler: async ({ db, query }) => {
    const rows = await db
      .select()
      .from(orders)
      .where(and(isNull(orders.exportedAt), inArray(orders.status, ['submitted', 'confirmed'])))
      .orderBy(orders.createdAt)
      .limit(query.limit);
    const items = rows.length
      ? await db
          .select()
          .from(orderItems)
          .where(
            inArray(
              orderItems.orderId,
              rows.map((r) => r.id),
            ),
          )
      : [];
    return rows.map((o) => ({ ...o, items: items.filter((i) => i.orderId === o.id) }));
  },
});

route(erpRouter, E, {
  method: 'post',
  path: '/orders/:id/ack',
  tag: 'erp',
  summary: 'ERP: Übernahme einer Bestellung bestätigen (optional mit Auftragsbestätigung)',
  access: { kind: 'apiKey', scope: 'orders:write' },
  params: idParam,
  body: z.object({ erpReference: z.string().trim().min(1).max(60), confirm: z.boolean().default(false) }),
  handler: async ({ db, params, body, user, req }) =>
    db.transaction(async (tx) => {
      const [o] = await tx.select().from(orders).where(eq(orders.id, params.id)).for('update');
      if (!o) throw notFound('Bestellung');
      await tx
        .update(orders)
        .set({ exportedAt: new Date(), erpReference: body.erpReference })
        .where(eq(orders.id, o.id));
      if (body.confirm && o.status === 'submitted')
        await transition(tx, o, 'confirmed', null, 'Vom ERP bestätigt (' + body.erpReference + ')');
      await audit(
        tx,
        user,
        'erp.order_acknowledged',
        'order',
        o.id,
        { erpReference: body.erpReference, companyId: o.companyId },
        req,
      );
      return { ok: true };
    }),
});

route(erpRouter, E, {
  method: 'put',
  path: '/stock',
  tag: 'erp',
  summary: 'ERP: Lagerbestände übertragen (bis 1.000 Artikel pro Aufruf)',
  access: { kind: 'apiKey', scope: 'stock:write' },
  body: z.object({
    items: z
      .array(
        z.object({
          sku: z.string().trim().min(1).max(40),
          onHand: z.number().int().min(0),
          restockDate: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .nullable()
            .optional(),
        }),
      )
      .min(1)
      .max(1000),
  }),
  handler: async ({ db, body }) => {
    const variants = await db
      .select({ id: productVariants.id, sku: productVariants.sku })
      .from(productVariants)
      .where(
        inArray(
          productVariants.sku,
          body.items.map((i) => i.sku.toUpperCase()),
        ),
      );
    const map = new Map(variants.map((v) => [v.sku, v.id]));
    const unknown: string[] = [];
    let updated = 0;
    for (const i of body.items) {
      const id = map.get(i.sku.toUpperCase());
      if (!id) {
        unknown.push(i.sku);
        continue;
      }
      await db
        .insert(stockLevels)
        .values({ variantId: id, onHand: i.onHand, restockDate: i.restockDate ?? null })
        .onConflictDoUpdate({
          target: stockLevels.variantId,
          set: { onHand: i.onHand, restockDate: i.restockDate ?? null, updatedAt: new Date() },
        });
      updated++;
    }
    return { updated, unknown };
  },
});

route(erpRouter, E, {
  method: 'put',
  path: '/prices',
  tag: 'erp',
  summary: 'ERP: Listenpreise übertragen',
  access: { kind: 'apiKey', scope: 'prices:write' },
  body: z.object({
    priceListCode: z.string().min(1).max(20).default('STANDARD'),
    items: z
      .array(z.object({ sku: z.string().trim().min(1).max(40), priceCents: z.number().int().min(1) }))
      .min(1)
      .max(1000),
  }),
  handler: async ({ db, body }) => {
    const [pl] = await db.select().from(priceLists).where(eq(priceLists.code, body.priceListCode));
    if (!pl) throw unprocessable('Preisliste unbekannt.', 'invalid-price-list');
    const variants = await db
      .select({ id: productVariants.id, sku: productVariants.sku })
      .from(productVariants)
      .where(
        inArray(
          productVariants.sku,
          body.items.map((i) => i.sku.toUpperCase()),
        ),
      );
    const map = new Map(variants.map((v) => [v.sku, v.id]));
    let updated = 0;
    for (const i of body.items) {
      const id = map.get(i.sku.toUpperCase());
      if (!id) continue;
      await db
        .insert(priceListItems)
        .values({ priceListId: pl.id, variantId: id, priceCents: i.priceCents })
        .onConflictDoUpdate({
          target: [priceListItems.priceListId, priceListItems.variantId],
          set: { priceCents: i.priceCents },
        });
      updated++;
    }
    return { updated, unknown: body.items.length - updated };
  },
});

route(erpRouter, E, {
  method: 'post',
  path: '/sync-now',
  tag: 'erp',
  summary: 'Admin: noch nicht übertragene Bestellungen jetzt an das ERP senden',
  access: ADMIN,
  handler: async ({ db }) => {
    const pending = await db
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          isNull(orders.exportedAt),
          inArray(orders.status, ['submitted', 'confirmed', 'partially_shipped']),
        ),
      )
      .limit(100);
    for (const p of pending) await enqueue('erp-export', { orderId: p.id });
    return { queued: pending.length };
  },
});
