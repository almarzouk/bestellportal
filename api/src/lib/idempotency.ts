import { and, eq } from 'drizzle-orm';
import type { Request } from 'express';
import { db } from '../db/client.js';
import { idempotencyKeys } from '../db/schema/index.js';
import { sha256 } from './auth.js';
import { badRequest, conflict, Problem, unprocessable } from './problem.js';

/**
 * Speichert die Antwort pro (Person, Route, Idempotency-Key). Eine Wiederholung
 * mit gleichem Schlüssel liefert die gespeicherte Antwort statt einer zweiten Ausführung.
 */
export async function withIdempotency(
  req: Request,
  userId: string,
  route: string,
  status: number,
  run: () => Promise<unknown>,
): Promise<{ status: number; body: unknown }> {
  const key = req.header('Idempotency-Key');
  if (!key || key.length < 8 || key.length > 100) {
    throw badRequest('Header Idempotency-Key (8–100 Zeichen) ist erforderlich.', 'idempotency-key-missing');
  }
  const scopedRoute = `${route}:${JSON.stringify(req.params)}`;
  const requestHash = sha256(JSON.stringify(req.body ?? {}));
  const inserted = await db
    .insert(idempotencyKeys)
    .values({ key, userId, route: scopedRoute, requestHash })
    .onConflictDoNothing()
    .returning({ id: idempotencyKeys.id });

  if (inserted.length === 0) {
    const [existing] = await db
      .select()
      .from(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.userId, userId),
          eq(idempotencyKeys.route, scopedRoute),
          eq(idempotencyKeys.key, key),
        ),
      );
    if (!existing) throw conflict('Anfrage wird gerade verarbeitet.', 'idempotency-in-progress');
    if (existing.requestHash !== requestHash) {
      throw unprocessable(
        'Der Idempotency-Key wurde bereits mit anderen Daten verwendet.',
        'idempotency-mismatch',
      );
    }
    if (existing.responseStatus == null) {
      throw conflict('Eine Anfrage mit diesem Schlüssel wird gerade verarbeitet.', 'idempotency-in-progress');
    }
    return { status: existing.responseStatus, body: existing.responseBody };
  }

  const id = inserted[0]!.id;
  try {
    const body = await run();
    await db
      .update(idempotencyKeys)
      .set({ responseStatus: status, responseBody: body as object })
      .where(eq(idempotencyKeys.id, id));
    return { status, body };
  } catch (err) {
    // fachliche Fehler (4xx) werden gespeichert, technische Fehler erlauben einen neuen Versuch
    if (err instanceof Problem && err.status < 500) {
      await db
        .update(idempotencyKeys)
        .set({ responseStatus: err.status, responseBody: err.toJSON() })
        .where(eq(idempotencyKeys.id, id));
    } else {
      await db.delete(idempotencyKeys).where(eq(idempotencyKeys.id, id));
    }
    throw err;
  }
}
