import { and, eq, isNull } from 'drizzle-orm';
import type { Request } from 'express';
import { db } from '../db/client.js';
import { apiKeys } from '../db/schema/index.js';
import { sha256, verifyAccessToken, type Principal } from './auth.js';

export const ACCESS_COOKIE = 'bp_at';
export const REFRESH_COOKIE = 'bp_rt';

/** Ermittelt die anfragende Person aus Cookie (Web) oder Bearer-API-Schlüssel (ERP). */
export async function authenticate(req: Request, allowApiKey: boolean): Promise<Principal | null> {
  const header = req.headers.authorization;
  if (allowApiKey && header?.startsWith('Bearer bpk_')) {
    const key = header.slice('Bearer '.length).trim();
    const [row] = await db
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.keyHash, sha256(key)), isNull(apiKeys.revokedAt)))
      .limit(1);
    if (!row) return null;
    // höchstens einmal pro Minute aktualisieren
    if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
      await db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, row.id));
    }
    return {
      userId: row.id,
      kind: 'staff',
      email: '',
      name: `API-Schlüssel ${row.name}`,
      roles: [],
      companyId: null,
      isDemo: false,
      apiKey: { id: row.id, scopes: row.scopes },
    };
  }
  const token = (req.cookies as Record<string, string> | undefined)?.[ACCESS_COOKIE];
  if (!token) return null;
  return verifyAccessToken(token);
}
