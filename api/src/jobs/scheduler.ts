import { Cron } from 'croner';
import { and, eq, isNull, lt, sql } from 'drizzle-orm';
import { env } from '../config/env.js';
import { db } from '../db/client.js';
import { carts, idempotencyKeys, refreshTokens } from '../db/schema/index.js';
import { logger } from '../lib/logger.js';
import { expireQuotes } from '../modules/quotes/quotes.routes.js';
import { notify } from '../services/notify.service.js';
import { retryDueWebhooks } from '../services/webhook.service.js';
import { outerId } from '../db/sql.js';

const TZ = 'Europe/Berlin';

/** Aufgabe nur in einer Instanz gleichzeitig ausführen (PostgreSQL Advisory Lock) */
async function exclusive(name: string, fn: () => Promise<unknown>) {
  const key = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
  const client = await (await import('../db/client.js')).pool.connect();
  try {
    const { rows } = await client.query<{ ok: boolean }>('select pg_try_advisory_lock($1) as ok', [key]);
    if (!rows[0]?.ok) return;
    try {
      await fn();
    } finally {
      await client.query('select pg_advisory_unlock($1)', [key]);
    }
  } catch (err) {
    logger.error({ err, name }, 'Geplante Aufgabe fehlgeschlagen');
  } finally {
    client.release();
  }
}

export async function remindAbandonedCarts() {
  const stale = await db
    .select({ id: carts.id, userId: carts.userId })
    .from(carts)
    .where(
      and(
        lt(carts.updatedAt, sql`now() - interval '2 days'`),
        isNull(carts.reminderSentAt),
        isNull(carts.onBehalfOfUserId),
        sql`exists (select 1 from cart_items i where i.cart_id = ${outerId(carts)})`,
      ),
    )
    .limit(200);
  for (const c of stale) {
    await notify(db, [c.userId], {
      type: 'cart.reminder',
      title: 'Ihr Warenkorb wartet',
      body: 'Sie haben noch Artikel im Warenkorb. Preise und Verfügbarkeit werden beim Absenden neu geprüft.',
      link: '/portal/warenkorb',
    });
    await db.update(carts).set({ reminderSentAt: new Date() }).where(eq(carts.id, c.id));
  }
  return stale.length;
}

export async function cleanup() {
  await db.delete(idempotencyKeys).where(lt(idempotencyKeys.createdAt, sql`now() - interval '7 days'`));
  await db.delete(refreshTokens).where(lt(refreshTokens.expiresAt, sql`now() - interval '1 day'`));
  // DSGVO: gekürzte IP-Adressen im Prüfprotokoll nach 90 Tagen entfernen
  await db.execute(
    sql`update audit_events set ip = null where ip is not null and created_at < now() - interval '90 days'`,
  );
}

export function startScheduler() {
  const jobs = [
    new Cron('* * * * *', { timezone: TZ, protect: true }, () => exclusive('webhooks', retryDueWebhooks)),
    new Cron('15 * * * *', { timezone: TZ, protect: true }, () =>
      exclusive('quotes', () => expireQuotes(db)),
    ),
    new Cron('0 9 * * *', { timezone: TZ, protect: true }, () => exclusive('carts', remindAbandonedCarts)),
    new Cron('30 2 * * *', { timezone: TZ, protect: true }, () => exclusive('cleanup', cleanup)),
  ];
  if (env.DEMO_MODE) {
    jobs.push(
      new Cron('0 3 * * *', { timezone: TZ, protect: true }, () =>
        exclusive('demo-reset', async () => {
          const { resetDemoData } = await import('../seed/seed.js');
          await resetDemoData();
          logger.info('Demo-Daten zurückgesetzt');
        }),
      ),
    );
  }
  logger.info({ jobs: jobs.length }, 'Zeitplan gestartet');
  return () => jobs.forEach((j) => j.stop());
}
