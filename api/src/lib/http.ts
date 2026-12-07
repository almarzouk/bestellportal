import { OpenAPIRegistry, extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import type { NextFunction, Request, Response, Router } from 'express';
import { z, type ZodType } from 'zod';
import { db, type Db } from '../db/client.js';
import { authenticate } from './auth-middleware.js';
import { hasRole, type Principal, type Role } from './auth.js';
import { withIdempotency } from './idempotency.js';
import { demoReadOnly, forbidden, unauthorized } from './problem.js';

extendZodWithOpenApi(z);

export const registry = new OpenAPIRegistry();
registry.registerComponent('securitySchemes', 'cookieAuth', { type: 'apiKey', in: 'cookie', name: 'bp_at' });
registry.registerComponent('securitySchemes', 'apiKey', { type: 'http', scheme: 'bearer' });

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
/**
 * public   – ohne Anmeldung
 * user     – jede angemeldete Person
 * customer – Kundenportal (optional eingeschränkt durch roles)
 * staff    – internes Team (optional eingeschränkt durch roles)
 * apiKey   – ERP-Integration per API-Schlüssel mit scope
 */
type Access =
  | { kind: 'public' }
  | { kind: 'user' }
  | { kind: 'customer'; roles?: readonly Role[] }
  | { kind: 'staff'; roles?: readonly Role[] }
  | { kind: 'apiKey'; scope: string; orStaff?: readonly Role[] };

export interface Ctx<P, Q, B> {
  req: Request;
  res: Response;
  user: Principal;
  params: P;
  query: Q;
  body: B;
  db: Db;
}

interface RouteDef<P extends ZodType, Q extends ZodType, B extends ZodType> {
  method: Method;
  path: string;
  tag: string;
  summary: string;
  access: Access;
  params?: P;
  query?: Q;
  body?: B;
  response?: ZodType;
  status?: number;
  /** Idempotency-Key-Header ist Pflicht (Bestellungen, Zahlungen ...) */
  idempotent?: boolean;
  /** schreibende Aktion, die auch Demo-Konten ausführen dürfen (Login/Logout) */
  allowDemo?: boolean;
  /** eigene Antwort (Datei-Download etc.) – handler schreibt selbst in res */
  raw?: boolean;
  handler: (ctx: Ctx<z.infer<P>, z.infer<Q>, z.infer<B>>) => Promise<unknown>;
}

const toOpenApiPath = (p: string) => p.replace(/:([a-zA-Z]+)/g, '{$1}');
const ANON: Principal = {
  userId: '',
  kind: 'customer',
  email: '',
  name: '',
  roles: [],
  companyId: null,
  isDemo: false,
};

export function route<P extends ZodType = ZodType, Q extends ZodType = ZodType, B extends ZodType = ZodType>(
  router: Router,
  basePath: string,
  def: RouteDef<P, Q, B>,
) {
  const fullPath = `/api/v1${basePath}${def.path}`.replace(/\/$/, '') || '/';
  registry.registerPath({
    method: def.method,
    path: toOpenApiPath(fullPath),
    tags: [def.tag],
    summary: def.summary,
    security:
      def.access.kind === 'public'
        ? []
        : def.access.kind === 'apiKey'
          ? [{ apiKey: [] }, { cookieAuth: [] }]
          : [{ cookieAuth: [] }],
    request: {
      ...(def.params ? { params: def.params as never } : {}),
      ...(def.query ? { query: def.query as never } : {}),
      ...(def.body ? { body: { content: { 'application/json': { schema: def.body } } } } : {}),
      ...(def.idempotent
        ? { headers: z.object({ 'Idempotency-Key': z.string().min(8).max(100) }) as never }
        : {}),
    },
    responses: {
      [def.status ?? 200]: {
        description: 'Erfolg',
        ...(def.response ? { content: { 'application/json': { schema: def.response } } } : {}),
      },
      ...(def.access.kind !== 'public'
        ? { 401: { description: 'Nicht angemeldet' }, 403: { description: 'Keine Berechtigung' } }
        : {}),
    },
  });

  const handler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      let user = ANON;
      if (def.access.kind !== 'public') {
        const p = await authenticate(req, def.access.kind === 'apiKey');
        if (!p) throw unauthorized();
        user = p;
        authorize(def.access, user);
        if (user.isDemo && def.method !== 'get' && !def.allowDemo) throw demoReadOnly();
      }
      const params = def.params ? def.params.parse(req.params) : req.params;
      const query = def.query ? def.query.parse(req.query) : req.query;
      const body = def.body ? def.body.parse(req.body ?? {}) : req.body;
      const ctx = { req, res, user, params, query, body, db } as Ctx<z.infer<P>, z.infer<Q>, z.infer<B>>;
      const run = () => def.handler(ctx);
      const status = def.status ?? 200;
      if (def.idempotent) {
        const out = await withIdempotency(req, user.userId, `${def.method} ${fullPath}`, status, run);
        res.status(out.status).json(out.body);
        return;
      }
      const result = await run();
      if (def.raw) return;
      if (result === undefined) res.status(204).end();
      else res.status(status).json(result);
    } catch (err) {
      next(err);
    }
  };
  const expressPath = (basePath + def.path).replace(/\/$/, '') || '/';
  router[def.method](expressPath, handler);
}

function authorize(access: Access, user: Principal) {
  switch (access.kind) {
    case 'user':
      return;
    case 'customer':
      if (user.kind !== 'customer' || !user.companyId) throw forbidden('Nur für Kundenkonten.');
      if (access.roles && !hasRole(user, ...access.roles)) throw forbidden();
      return;
    case 'staff':
      if (user.kind !== 'staff') throw forbidden('Nur für interne Mitarbeitende.');
      if (access.roles && !hasRole(user, ...access.roles)) throw forbidden();
      return;
    case 'apiKey':
      if (user.apiKey) {
        if (!user.apiKey.scopes.includes(access.scope)) throw forbidden(`Scope ${access.scope} fehlt.`);
        return;
      }
      if (user.kind === 'staff' && access.orStaff && hasRole(user, ...access.orStaff)) return;
      throw forbidden();
    default:
      return;
  }
}

/** UUID-Parameter */
export const idParam = z.object({ id: z.string().uuid() });
