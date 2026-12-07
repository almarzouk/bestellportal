import type { Request } from 'express';
import type { DbOrTx } from '../db/client.js';
import { auditEvents } from '../db/schema/index.js';
import type { Principal } from './auth.js';

/** IP-Adresse gekürzt speichern (DSGVO): letztes Oktett bzw. letzte 80 Bit entfernen */
export function anonymizeIp(ip: string | undefined): string | null {
  if (!ip) return null;
  const v4 = ip.replace(/^::ffff:/, '');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v4)) return v4.replace(/\.\d+$/, '.0');
  return ip.split(':').slice(0, 3).join(':') + '::';
}

export async function audit(
  tx: DbOrTx,
  actor: Principal | null,
  action: string,
  entityType: string,
  entityId: string | null,
  details: Record<string, unknown> = {},
  req?: Request,
) {
  await tx.insert(auditEvents).values({
    actorId: actor && !actor.apiKey ? actor.userId : null,
    actorLabel: actor ? actor.name || actor.email : 'System',
    companyId: actor?.companyId ?? (details.companyId as string | undefined) ?? null,
    action,
    entityType,
    entityId,
    details,
    ip: anonymizeIp(req?.ip),
  });
}
