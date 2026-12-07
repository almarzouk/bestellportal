import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { notifications, users } from '../db/schema/index.js';
import { logger } from '../lib/logger.js';
import type { JobName } from './queue.js';

/** E-Mail-Versand: in dieser Demo protokolliert statt verschickt (kein SMTP-Konto). */
async function sendEmail(notificationId: string) {
  const [n] = await db
    .select({ n: notifications, email: users.email, isDemo: users.isDemo })
    .from(notifications)
    .innerJoin(users, eq(users.id, notifications.userId))
    .where(eq(notifications.id, notificationId));
  if (!n || n.n.emailedAt) return;
  logger.info({ to: n.email, subject: n.n.title }, 'E-Mail (simuliert)');
  await db.update(notifications).set({ emailedAt: new Date() }).where(eq(notifications.id, notificationId));
}

export async function runJob(name: JobName, data: Record<string, unknown>) {
  switch (name) {
    case 'email':
      return sendEmail(String(data.notificationId));
    case 'webhook': {
      const { deliverWebhook } = await import('../services/webhook.service.js');
      return deliverWebhook(String(data.deliveryId));
    }
    case 'import': {
      const { runImport } = await import('../modules/integration/import.service.js');
      return runImport(String(data.jobId), String(data.csv));
    }
    case 'erp-export': {
      const { exportOrderToErp } = await import('../modules/integration/erp.service.js');
      return exportOrderToErp(String(data.orderId));
    }
    default:
      logger.warn({ name }, 'Unbekannter Job');
  }
}
