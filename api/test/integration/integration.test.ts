import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { db, pool } from '../../src/db/client.js';
import { webhookDeliveries, webhookEndpoints } from '../../src/db/schema/index.js';
import {
  deliverWebhook,
  emitEvent,
  signPayload,
  verifySignature,
} from '../../src/services/webhook.service.js';
import { ACCOUNTS, app, login } from './helpers.js';

afterAll(async () => {
  await pool.end();
});

describe('Webhook-Signatur', () => {
  const secret = 'whsec_test';
  const body = JSON.stringify({ event: 'order.created', data: { orderNumber: 'BP-1' } });

  it('gültige Signatur wird akzeptiert', () => {
    expect(verifySignature(secret, body, signPayload(secret, body))).toBe(true);
  });
  it('veränderter Inhalt oder falsches Geheimnis wird abgewiesen', () => {
    const sig = signPayload(secret, body);
    expect(verifySignature(secret, body + ' ', sig)).toBe(false);
    expect(verifySignature('anderes', body, sig)).toBe(false);
    expect(verifySignature(secret, body, 't=1,v1=abc')).toBe(false);
    expect(verifySignature(secret, body, '')).toBe(false);
  });
  it('alte Zeitstempel werden abgewiesen (Replay-Schutz)', () => {
    const old = Math.floor(Date.now() / 1000) - 3600;
    expect(verifySignature(secret, body, signPayload(secret, body, old))).toBe(false);
  });
});

describe('Webhook-Zustellung mit Wiederholung', () => {
  it('scheitert zunächst, plant neuen Versuch und liefert dann signiert aus', async () => {
    const [ep] = await db
      .insert(webhookEndpoints)
      .values({ url: 'http://erp.test/hook', events: ['order.cancelled'], secret: 'whsec_retry' })
      .returning();
    await emitEvent(db, 'order.cancelled', { orderNumber: 'BP-TEST' });
    const [d] = await db.select().from(webhookDeliveries).where(eq(webhookDeliveries.endpointId, ep!.id));
    expect(d!.status).toBe('pending');

    await deliverWebhook(d!.id, (async () => new Response('down', { status: 503 })) as typeof fetch);
    const [afterFail] = await db.select().from(webhookDeliveries).where(eq(webhookDeliveries.id, d!.id));
    expect(afterFail).toMatchObject({ status: 'pending', attempts: 1, lastStatusCode: 503 });
    expect(afterFail!.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now());

    let seen: { body: string; signature: string } | undefined;
    await deliverWebhook(d!.id, (async (_url: string, init: RequestInit) => {
      const h = init.headers as Record<string, string>;
      seen = { body: String(init.body), signature: h['x-bestellportal-signature']! };
      return new Response('ok', { status: 200 });
    }) as unknown as typeof fetch);
    const [afterOk] = await db.select().from(webhookDeliveries).where(eq(webhookDeliveries.id, d!.id));
    expect(afterOk).toMatchObject({ status: 'success', attempts: 2 });
    expect(verifySignature('whsec_retry', seen!.body, seen!.signature)).toBe(true);
  });

  it('gibt nach der maximalen Anzahl Versuche auf', async () => {
    const [ep] = await db
      .insert(webhookEndpoints)
      .values({ url: 'http://erp.test/hook2', events: ['invoice.created'], secret: 'whsec_x' })
      .returning();
    await emitEvent(db, 'invoice.created', { invoiceNumber: 'RE-1' });
    const [d] = await db.select().from(webhookDeliveries).where(eq(webhookDeliveries.endpointId, ep!.id));
    const failing = (async () => new Response('', { status: 500 })) as typeof fetch;
    for (let i = 0; i < 6; i++) {
      await deliverWebhook(d!.id, failing);
    }
    const [final] = await db.select().from(webhookDeliveries).where(eq(webhookDeliveries.id, d!.id));
    expect(final).toMatchObject({ status: 'failed', attempts: 6 });
  });
});

describe('ERP-Schnittstelle mit API-Schlüsseln', () => {
  it('ohne Schlüssel 401, falscher Bereich 403, richtiger Bereich 200', async () => {
    const admin = await login(ACCOUNTS.admin);
    const readKey = (
      await admin
        .post('/api/v1/admin/api-keys')
        .send({ name: 'Nur lesen', scopes: ['orders:read'] })
        .expect(201)
    ).body.key as string;
    const stockKey = (
      await admin
        .post('/api/v1/admin/api-keys')
        .send({ name: 'Bestand', scopes: ['stock:write'] })
        .expect(201)
    ).body.key as string;
    expect(readKey).toMatch(/^bpk_/);

    const payload = { items: [{ sku: 'GIBT-ES-NICHT', onHand: 5 }] };
    expect((await request(app).put('/api/v1/erp/stock').send(payload)).status).toBe(401);
    expect(
      (await request(app).put('/api/v1/erp/stock').set('Authorization', 'Bearer bpk_falsch').send(payload))
        .status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .put('/api/v1/erp/stock')
          .set('Authorization', 'Bearer ' + readKey)
          .send(payload)
      ).status,
    ).toBe(403);
    const ok = await request(app)
      .put('/api/v1/erp/stock')
      .set('Authorization', 'Bearer ' + stockKey)
      .send(payload);
    expect(ok.status).toBe(200);

    // Schlüssel darf keine Kundendaten lesen
    expect(
      (
        await request(app)
          .get('/api/v1/customers')
          .set('Authorization', 'Bearer ' + stockKey)
      ).status,
    ).toBe(401);
  });

  it('widerrufene Schlüssel funktionieren nicht mehr', async () => {
    const admin = await login(ACCOUNTS.admin);
    const created = (
      await admin
        .post('/api/v1/admin/api-keys')
        .send({ name: 'Kurzlebig', scopes: ['orders:read'] })
        .expect(201)
    ).body;
    expect(
      (
        await request(app)
          .get('/api/v1/erp/orders')
          .set('Authorization', 'Bearer ' + created.key)
      ).status,
    ).toBe(200);
    await admin.post(`/api/v1/admin/api-keys/${created.id}/revoke`).send({}).expect(200);
    expect(
      (
        await request(app)
          .get('/api/v1/erp/orders')
          .set('Authorization', 'Bearer ' + created.key)
      ).status,
    ).toBe(401);
  });
});

describe('Korrelierte Unterabfragen in Listen', () => {
  it('Webhook-Statistik und Positionszahlen beziehen sich auf die äußere Zeile', async () => {
    const admin = await login(ACCOUNTS.admin);
    const [ep] = await db
      .insert(webhookEndpoints)
      .values({ url: 'http://erp.test/stats', events: ['order.shipped'], secret: 'whsec_stats' })
      .returning();
    await db.insert(webhookDeliveries).values([
      { endpointId: ep!.id, event: 'order.shipped', payload: {}, status: 'success', attempts: 1 },
      { endpointId: ep!.id, event: 'order.shipped', payload: {}, status: 'success', attempts: 1 },
      { endpointId: ep!.id, event: 'order.shipped', payload: {}, status: 'failed', attempts: 6 },
    ]);
    const list = (await admin.get('/api/v1/admin/webhooks').expect(200)).body as {
      id: string;
      delivered: number;
      failed: number;
    }[];
    expect(list.find((w) => w.id === ep!.id)).toMatchObject({ delivered: 2, failed: 1 });

    const orders = (await admin.get('/api/v1/orders').query({ pageSize: 20 }).expect(200)).body.items as {
      itemCount: number;
    }[];
    expect(orders.length).toBeGreaterThan(0);
    expect(orders.every((o) => Number(o.itemCount) >= 1)).toBe(true);
  });
});
