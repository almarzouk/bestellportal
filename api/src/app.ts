import { OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import cookieParser from 'cookie-parser';
import { sql } from 'drizzle-orm';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import { pinoHttp } from 'pino-http';
import { ZodError } from 'zod';
import { env } from './config/env.js';
import { db } from './db/client.js';
import { registry } from './lib/http.js';
import { logger } from './lib/logger.js';
import { Problem } from './lib/problem.js';
import { adminRouter, reportsRouter } from './modules/admin/admin.routes.js';
import { catalogAdminRouter } from './modules/admin/catalog-admin.routes.js';
import { pricingAdminRouter } from './modules/admin/pricing-admin.routes.js';
import { authRouter, meRouter } from './modules/auth/auth.routes.js';
import { cartRouter, templateRouter } from './modules/cart/cart.routes.js';
import { catalogRouter } from './modules/catalog/catalog.routes.js';
import { companyRouter, inviteRouter } from './modules/company/company.routes.js';
import { customersRouter, repRouter } from './modules/customers/customers.routes.js';
import { financeRouter } from './modules/finance/finance.routes.js';
import { fulfilmentRouter } from './modules/fulfilment/fulfilment.routes.js';
import { erpRouter, integrationRouter } from './modules/integration/integration.routes.js';
import { approvalsRouter, ordersRouter } from './modules/orders/orders.routes.js';
import { quotesRouter } from './modules/quotes/quotes.routes.js';
import { returnsRouter } from './modules/returns/returns.routes.js';

export function buildOpenApi() {
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'BestellPortal API',
      version: '1.0.0',
      description:
        'B2B-Bestellportal für den Großhandel. Fehler im Format RFC 9457 (application/problem+json). ' +
        'Listen: page, pageSize, sort, q. Bestellungen und Angebotsannahmen erfordern den Header Idempotency-Key.',
    },
    servers: [{ url: '/' }],
  });
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.set('query parser', 'extended');

  app.use((req, res, next) => {
    const id = (req.headers['x-request-id'] as string | undefined)?.slice(0, 64) ?? randomUUID();
    res.setHeader('X-Request-Id', id);
    (req as Request & { id: string }).id = id;
    next();
  });
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req as Request & { id: string }).id,
      autoLogging: { ignore: (req) => req.url === '/api/health' },
    }),
  );
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use(express.json({ limit: '3mb' }));
  app.use(cookieParser());

  // CSRF-Schutz (zusätzlich zu SameSite=Lax): schreibende Anfragen aus dem Browser
  // müssen von der eigenen Oberfläche stammen.
  app.use((req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.headers.origin;
    if (origin && origin !== env.APP_ORIGIN && !req.headers.authorization) {
      return next(
        new Problem(403, 'Ungültige Herkunft', 'Anfrage von fremder Herkunft abgelehnt.', 'bad-origin'),
      );
    }
    next();
  });

  const limited = (limit: number, skipSuccessfulRequests = false) =>
    rateLimit({
      windowMs: 15 * 60_000,
      limit: env.NODE_ENV === 'test' ? 1000 : limit,
      skipSuccessfulRequests,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      handler: (_req, res) =>
        res
          .status(429)
          .type('application/problem+json')
          .json(
            new Problem(
              429,
              'Zu viele Versuche',
              'Bitte warten Sie einige Minuten.',
              'rate-limited',
            ).toJSON(),
          ),
    });
  // Anmeldung: nur Fehlversuche zählen (viele Mitarbeitende hinter einer Firmen-IP), zusätzlich Kontosperre nach Fehlversuchen
  app.use(['/api/v1/auth/login', '/api/v1/me/password', '/api/v1/me/erase'], limited(20, true));
  app.use(['/api/v1/auth/register', '/api/v1/auth/accept-invite'], limited(20));
  app.use(
    '/api/v1',
    rateLimit({
      windowMs: 60_000,
      limit: env.NODE_ENV === 'test' ? 100_000 : 600,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
    }),
  );

  app.get(['/api/health', '/api/v1/health'], async (_req, res) => {
    try {
      await db.execute(sql`select 1`);
      res.json({ status: 'ok', db: 'ok', time: new Date().toISOString() });
    } catch {
      res.status(503).json({ status: 'degraded', db: 'down' });
    }
  });

  const openapi = buildOpenApi();
  app.get('/api/v1/openapi.json', (_req, res) => res.json(openapi));

  const v1 = express.Router();
  for (const r of [
    authRouter,
    inviteRouter,
    meRouter,
    companyRouter,
    catalogRouter,
    cartRouter,
    templateRouter,
    ordersRouter,
    approvalsRouter,
    fulfilmentRouter,
    financeRouter,
    returnsRouter,
    quotesRouter,
    customersRouter,
    repRouter,
    catalogAdminRouter,
    pricingAdminRouter,
    adminRouter,
    reportsRouter,
    integrationRouter,
    erpRouter,
  ]) {
    v1.use(r);
  }
  app.use('/api/v1', v1);

  app.use('/api', (req, _res, next) =>
    next(
      new Problem(404, 'Nicht gefunden', 'Unbekannter Endpunkt ' + req.method + ' ' + req.path, 'not-found'),
    ),
  );

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    let problem: Problem;
    if (err instanceof Problem) problem = err;
    else if (err instanceof ZodError) {
      problem = new Problem(422, 'Validierungsfehler', 'Bitte prüfen Sie die Eingaben.', 'validation', {
        errors: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    } else if (err instanceof SyntaxError && 'body' in (err as object)) {
      problem = new Problem(
        400,
        'Ungültiges JSON',
        'Der Anfragetext ist kein gültiges JSON.',
        'invalid-json',
      );
    } else if ((err as { type?: string }).type === 'entity.too.large') {
      problem = new Problem(413, 'Zu groß', 'Die Anfrage ist zu groß.', 'too-large');
    } else {
      req.log?.error({ err }, 'Unerwarteter Fehler');
      problem = new Problem(
        500,
        'Interner Fehler',
        'Es ist ein unerwarteter Fehler aufgetreten.',
        'internal',
      );
    }
    res.status(problem.status).type('application/problem+json').json(problem.toJSON(req.originalUrl));
  });

  return app;
}
