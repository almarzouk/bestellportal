import { createHmac } from 'node:crypto';
import { and, eq, lte, or, isNull, sql } from 'drizzle-orm';
import { db, type DbOrTx } from '../db/client.js';
import { webhookDeliveries, webhookEndpoints } from '../db/schema/index.js';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { assertPublicUrl } from '../lib/ssrf.js';
import { enqueue } from '../jobs/queue.js';

export const WEBHOOK_EVENTS = [
  'order.created',
  'order.approved',
  'order.confirmed',
  'order.shipped',
  'order.cancelled',
  'quote.accepted',
  'return.approved',
  'invoice.created',
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

/** Signatur wie bei Stripe: t=<unix>,v1=HMAC-SHA256(secret, `${t}.${body}`) */
export function signPayload(secret: string, body: string, timestamp = Math.floor(Date.now() / 1000)) {
  const v1 = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return `t=${timestamp},v1=${v1}`;
}

export function verifySignature(secret: string, body: string, header: string, toleranceSec = 300) {
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=') as [string, string]));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  const expected = signPayload(secret, body, t).split('v1=')[1]!;
  const given = parts.v1 ?? '';
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

/** Ereignis an alle abonnierten Endpunkte verteilen (in der Transaktion des Auslösers). */
export async function emitEvent(tx: DbOrTx, event: WebhookEvent, data: Record<string, unknown>) {
  const endpoints = await tx
    .select({ id: webhookEndpoints.id })
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.isActive, true), sql`${webhookEndpoints.events} ? ${event}`));
  if (endpoints.length === 0) return;
  const payload = { event, occurredAt: new Date().toISOString(), data };
  const rows = await tx
    .insert(webhookDeliveries)
    .values(endpoints.map((e) => ({ endpointId: e.id, event, payload, nextAttemptAt: new Date() })))
    .returning({ id: webhookDeliveries.id });
  for (const r of rows) await enqueue('webhook', { deliveryId: r.id });
}

const MAX_ATTEMPTS = 6;
/** 30 s, 2 min, 8 min, 32 min, ~2 h */
export const backoffMs = (attempt: number) => 30_000 * 4 ** (attempt - 1);

export async function deliverWebhook(deliveryId: string, fetchImpl: typeof fetch = fetch) {
  const [d] = await db
    .select({ delivery: webhookDeliveries, endpoint: webhookEndpoints })
    .from(webhookDeliveries)
    .innerJoin(webhookEndpoints, eq(webhookEndpoints.id, webhookDeliveries.endpointId))
    .where(eq(webhookDeliveries.id, deliveryId));
  if (!d || d.delivery.status !== 'pending') return;
  const body = JSON.stringify({ id: d.delivery.id, ...(d.delivery.payload as object) });
  const attempts = d.delivery.attempts + 1;
  let statusCode: number | null = null;
  let error: string | null = null;
  try {
    if (env.NODE_ENV === 'production')
      await assertPublicUrl(d.endpoint.url, env.ERP_MOCK_URL ? [new URL(env.ERP_MOCK_URL).origin] : []);
    const res = await fetchImpl(d.endpoint.url, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/json',
        'user-agent': 'BestellPortal-Webhooks/1.0',
        'x-bestellportal-event': d.delivery.event,
        'x-bestellportal-delivery': d.delivery.id,
        'x-bestellportal-signature': signPayload(d.endpoint.secret, body),
      },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    statusCode = res.status;
    if (!res.ok) error = `HTTP ${res.status}`;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const ok = error === null;
  const giveUp = !ok && attempts >= MAX_ATTEMPTS;
  await db
    .update(webhookDeliveries)
    .set({
      attempts,
      lastStatusCode: statusCode,
      lastError: error,
      status: ok ? 'success' : giveUp ? 'failed' : 'pending',
      deliveredAt: ok ? new Date() : null,
      nextAttemptAt: ok || giveUp ? null : new Date(Date.now() + backoffMs(attempts)),
    })
    .where(eq(webhookDeliveries.id, d.delivery.id));
  if (!ok) logger.warn({ deliveryId, attempts, error }, 'Webhook-Zustellung fehlgeschlagen');
}

/** Fällige Wiederholungen (vom Worker periodisch aufgerufen) */
export async function retryDueWebhooks() {
  const due = await db
    .select({ id: webhookDeliveries.id })
    .from(webhookDeliveries)
    .where(
      and(
        eq(webhookDeliveries.status, 'pending'),
        or(isNull(webhookDeliveries.nextAttemptAt), lte(webhookDeliveries.nextAttemptAt, new Date())),
      ),
    )
    .limit(50);
  for (const d of due) await deliverWebhook(d.id);
  return due.length;
}
