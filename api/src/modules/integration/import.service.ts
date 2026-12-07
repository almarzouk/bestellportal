import { eq } from 'drizzle-orm';
import { db } from '../../db/client.js';
import {
  categories,
  importJobs,
  packagingUnits,
  priceListItems,
  priceLists,
  productVariants,
  products,
  stockLevels,
} from '../../db/schema/index.js';
import { logger } from '../../lib/logger.js';

/** Einfacher CSV-Parser mit Anführungszeichen; Trennzeichen ; oder , (automatisch erkannt). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

const parseEuro = (v: string) => {
  const n = Number(v.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
};

/**
 * Formate (Kopfzeile Pflicht):
 *  products: sku;produkt;variante;kategorie;marke;einheit;vpe;mindestmenge;ust
 *  prices:   sku;preis;preisliste
 *  stock:    sku;bestand;wareneingang
 */
export async function runImport(jobId: string, csv: string) {
  const [job] = await db.select().from(importJobs).where(eq(importJobs.id, jobId));
  if (!job) return;
  await db.update(importJobs).set({ status: 'running' }).where(eq(importJobs.id, jobId));
  const rows = parseCsv(csv);
  const header = (rows.shift() ?? []).map((h) => h.toLowerCase());
  const col = (name: string) => header.indexOf(name);
  const errors: { row: number; message: string }[] = [];
  let processed = 0;
  try {
    for (const [idx, r] of rows.entries()) {
      const line = idx + 2;
      const get = (name: string) => (col(name) >= 0 ? (r[col(name)] ?? '') : '');
      const sku = get('sku').toUpperCase();
      if (!sku) {
        errors.push({ row: line, message: 'SKU fehlt' });
        continue;
      }
      try {
        if (job.kind === 'stock') {
          const qty = Number(get('bestand'));
          if (!Number.isInteger(qty) || qty < 0) throw new Error('Bestand ungültig');
          const [v] = await db
            .select({ id: productVariants.id })
            .from(productVariants)
            .where(eq(productVariants.sku, sku));
          if (!v) throw new Error('SKU unbekannt');
          const restock = get('wareneingang') || null;
          await db
            .insert(stockLevels)
            .values({ variantId: v.id, onHand: qty, restockDate: restock })
            .onConflictDoUpdate({
              target: stockLevels.variantId,
              set: { onHand: qty, restockDate: restock, updatedAt: new Date() },
            });
        } else if (job.kind === 'prices') {
          const cents = parseEuro(get('preis'));
          if (!cents) throw new Error('Preis ungültig');
          const [v] = await db
            .select({ id: productVariants.id })
            .from(productVariants)
            .where(eq(productVariants.sku, sku));
          if (!v) throw new Error('SKU unbekannt');
          const code = get('preisliste') || 'STANDARD';
          const [pl] = await db.select().from(priceLists).where(eq(priceLists.code, code));
          if (!pl) throw new Error('Preisliste ' + code + ' unbekannt');
          await db
            .insert(priceListItems)
            .values({ priceListId: pl.id, variantId: v.id, priceCents: cents })
            .onConflictDoUpdate({
              target: [priceListItems.priceListId, priceListItems.variantId],
              set: { priceCents: cents },
            });
        } else {
          const [cat] = await db
            .select()
            .from(categories)
            .where(eq(categories.slug, get('kategorie')));
          if (!cat) throw new Error('Kategorie ' + get('kategorie') + ' unbekannt (Slug angeben)');
          const name = get('produkt');
          if (name.length < 2) throw new Error('Produktname fehlt');
          const slug = name
            .toLowerCase()
            .replace(/ä/g, 'ae')
            .replace(/ö/g, 'oe')
            .replace(/ü/g, 'ue')
            .replace(/ß/g, 'ss')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '');
          const vat = Number(get('ust') || '19');
          await db.transaction(async (tx) => {
            const [p] = await tx
              .insert(products)
              .values({
                categoryId: cat.id,
                slug,
                name,
                brand: get('marke') || null,
                vatRate: vat === 7 ? 7 : 19,
              })
              .onConflictDoUpdate({
                target: products.slug,
                set: { name, brand: get('marke') || null, updatedAt: new Date() },
              })
              .returning();
            const [v] = await tx
              .insert(productVariants)
              .values({
                productId: p!.id,
                sku,
                name: get('variante') || 'Standard',
                baseUnit: get('einheit') || 'Stück',
              })
              .onConflictDoUpdate({
                target: productVariants.sku,
                set: { name: get('variante') || 'Standard' },
              })
              .returning();
            const per = Math.max(1, Number(get('vpe') || '1'));
            const min = Math.max(1, Number(get('mindestmenge') || String(per)));
            await tx
              .insert(packagingUnits)
              .values({ variantId: v!.id, quantityPerUnit: per, minOrderQuantity: min })
              .onConflictDoUpdate({
                target: packagingUnits.variantId,
                set: { quantityPerUnit: per, minOrderQuantity: min },
              });
            await tx.insert(stockLevels).values({ variantId: v!.id, onHand: 0 }).onConflictDoNothing();
          });
        }
        processed++;
      } catch (e) {
        errors.push({ row: line, message: e instanceof Error ? e.message : String(e) });
      }
      if (idx % 50 === 0) {
        await db
          .update(importJobs)
          .set({ processedRows: processed, errorRows: errors.length })
          .where(eq(importJobs.id, jobId));
      }
    }
    await db
      .update(importJobs)
      .set({
        status: 'done',
        totalRows: rows.length,
        processedRows: processed,
        errorRows: errors.length,
        errors: errors.slice(0, 200),
        finishedAt: new Date(),
      })
      .where(eq(importJobs.id, jobId));
  } catch (err) {
    logger.error({ err, jobId }, 'Import fehlgeschlagen');
    await db
      .update(importJobs)
      .set({ status: 'failed', errors: [{ row: 0, message: 'Interner Fehler' }], finishedAt: new Date() })
      .where(eq(importJobs.id, jobId));
  }
}
