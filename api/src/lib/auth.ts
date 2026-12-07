import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { env } from '../config/env.js';

export type Role = 'buyer' | 'approver' | 'customer_admin' | 'inside_sales' | 'field_sales' | 'admin';
export const CUSTOMER_ROLES: Role[] = ['buyer', 'approver', 'customer_admin'];
export const STAFF_ROLES: Role[] = ['inside_sales', 'field_sales', 'admin'];

export interface Principal {
  userId: string;
  kind: 'customer' | 'staff';
  email: string;
  name: string;
  roles: Role[];
  companyId: string | null;
  isDemo: boolean;
  /** gesetzt, wenn per API-Schlüssel authentifiziert */
  apiKey?: { id: string; scopes: string[] };
}

export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_DAYS = 30;
const secret = new TextEncoder().encode(env.JWT_SECRET);

export async function signAccessToken(p: Principal): Promise<string> {
  return new SignJWT({
    kind: p.kind,
    email: p.email,
    name: p.name,
    roles: p.roles,
    cid: p.companyId,
    demo: p.isDemo,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(p.userId)
    .setIssuer('bestellportal')
    .setAudience('bestellportal-web')
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TTL_SECONDS}s`)
    .sign(secret);
}

export async function verifyAccessToken(token: string): Promise<Principal | null> {
  try {
    const { payload } = await jwtVerify(token, secret, {
      issuer: 'bestellportal',
      audience: 'bestellportal-web',
      algorithms: ['HS256'],
    });
    return {
      userId: String(payload.sub),
      kind: payload.kind as Principal['kind'],
      email: String(payload.email),
      name: String(payload.name),
      roles: (payload.roles as Role[]) ?? [],
      companyId: (payload.cid as string | null) ?? null,
      isDemo: Boolean(payload.demo),
    };
  } catch {
    return null;
  }
}

// Argon2id mit OWASP-Mindestparametern (19 MiB, 2 Iterationen)
const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
export const hashPassword = (pw: string) => argonHash(pw, ARGON);
export const verifyPassword = (hash: string, pw: string) => argonVerify(hash, pw).catch(() => false);

export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

export const hasRole = (p: Principal, ...roles: readonly Role[]) => p.roles.some((r) => roles.includes(r));
export const isStaff = (p: Principal) => p.kind === 'staff';
