import { createHmac } from 'node:crypto';

// Ohne Abhängigkeiten von Datenbank oder Konfiguration, damit auch die ERP-Simulation sie nutzen kann.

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
