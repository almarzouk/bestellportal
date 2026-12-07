/**
 * Simuliertes Warenwirtschaftssystem (ERP) für Entwicklung und Demo.
 *
 *  POST /orders          nimmt Bestellungen entgegen, antwortet mit einer ERP-Auftragsnummer
 *  POST /webhooks        empfängt signierte Webhooks des Portals und prüft die Signatur
 *  POST /simulate/stock  schickt Bestandsänderungen per API-Schlüssel an das Portal
 *  GET  /log             letzte 100 Ereignisse
 *
 * Mit ERP_MOCK_FAIL_RATE (0–1) lassen sich Ausfälle simulieren, um die Wiederholungslogik zu zeigen.
 */
import 'dotenv/config';
import express from 'express';
import { randomInt } from 'node:crypto';
import { verifySignature } from '../services/webhook.service.js';

const port = Number(process.env.ERP_MOCK_PORT ?? 4311);
const failRate = Number(process.env.ERP_MOCK_FAIL_RATE ?? 0);
const webhookSecret = process.env.ERP_WEBHOOK_SECRET ?? '';
const apiBase = (process.env.API_URL ?? 'http://127.0.0.1:4310') + '/api/v1';
const apiKey = process.env.ERP_MOCK_API_KEY ?? '';

const log: { at: string; kind: string; detail: unknown }[] = [];
const record = (kind: string, detail: unknown) => {
  log.unshift({ at: new Date().toISOString(), kind, detail });
  log.length = Math.min(log.length, 100);
  console.warn(JSON.stringify({ kind, detail }));
};

const app = express();
app.disable('x-powered-by');
app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'erp-mock' }));
app.get('/log', (_req, res) => res.json(log));

app.post('/orders', express.json({ limit: '1mb' }), (req, res) => {
  if (Math.random() < failRate) {
    record('order.rejected', { orderNumber: req.body?.orderNumber, reason: 'simulierter Ausfall' });
    return res.status(503).json({ error: 'ERP vorübergehend nicht erreichbar' });
  }
  const erpReference = 'ERP-' + String(randomInt(1_000_000, 9_999_999));
  record('order.received', {
    orderNumber: req.body?.orderNumber,
    lines: req.body?.lines?.length,
    erpReference,
  });
  res.status(201).json({ erpReference });
});

// Rohtext nötig, damit die Signatur über exakt die gesendeten Bytes geprüft wird
app.post('/webhooks', express.text({ type: '*/*', limit: '1mb' }), (req, res) => {
  const signature = req.header('X-BestellPortal-Signature') ?? '';
  const body = typeof req.body === 'string' ? req.body : '';
  if (webhookSecret && !verifySignature(webhookSecret, body, signature)) {
    record('webhook.invalid-signature', { signature: signature.slice(0, 20) + '…' });
    return res.status(401).json({ error: 'Ungültige Signatur' });
  }
  let event = 'unbekannt';
  try {
    event = (JSON.parse(body) as { event?: string }).event ?? event;
  } catch {
    /* ignorieren */
  }
  record('webhook.received', { event, verified: Boolean(webhookSecret) });
  res.json({ ok: true });
});

app.post('/simulate/stock', express.json(), async (req, res) => {
  if (!apiKey) return res.status(400).json({ error: 'ERP_MOCK_API_KEY nicht gesetzt' });
  const items = (req.body?.items as { sku: string; onHand: number }[] | undefined) ?? [];
  const r = await fetch(apiBase + '/erp/stock', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + apiKey },
    body: JSON.stringify({ items }),
  });
  const body = await r.json().catch(() => null);
  record('stock.pushed', { status: r.status, count: items.length });
  res.status(r.status).json(body);
});

const host = process.env.ERP_MOCK_HOST ?? '127.0.0.1';
app.listen(port, host, () => console.warn(`ERP-Simulation läuft auf http://${host}:${port}`));
