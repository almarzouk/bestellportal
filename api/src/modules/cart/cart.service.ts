import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { DbOrTx } from '../../db/client.js';
import {
  cartItems,
  carts,
  packagingUnits,
  productMedia,
  productVariants,
  products,
  stockLevels,
} from '../../db/schema/index.js';
import { applyPackaging } from '../../domain/packaging.js';
import { nextTier } from '../../domain/pricing.js';
import type { Principal } from '../../lib/auth.js';
import { totals } from '../../lib/money.js';
import { notFound, unprocessable } from '../../lib/problem.js';
import { priceVariants } from '../../services/pricing.service.js';

/** Warenkorb der Person holen bzw. anlegen. Kunden: immer eigenes Unternehmen. */
export async function getOrCreateCart(tx: DbOrTx, user: Principal) {
  const [c] = await tx.select().from(carts).where(eq(carts.userId, user.userId));
  if (c) {
    if (user.kind === 'customer' && c.companyId !== user.companyId) {
      await tx.delete(cartItems).where(eq(cartItems.cartId, c.id));
      const [u] = await tx
        .update(carts)
        .set({ companyId: user.companyId! })
        .where(eq(carts.id, c.id))
        .returning();
      return u!;
    }
    return c;
  }
  if (user.kind !== 'customer') {
    throw unprocessable('Bitte zuerst einen Kunden auswählen, für den bestellt wird.', 'no-cart-context');
  }
  const [n] = await tx.insert(carts).values({ userId: user.userId, companyId: user.companyId! }).returning();
  return n!;
}

export async function cartView(tx: DbOrTx, cartId: string) {
  const [cart] = await tx.select().from(carts).where(eq(carts.id, cartId));
  if (!cart) throw notFound('Warenkorb');
  const rows = await tx
    .select({
      id: cartItems.id,
      variantId: cartItems.variantId,
      quantity: cartItems.quantity,
      sku: productVariants.sku,
      variantName: productVariants.name,
      baseUnit: productVariants.baseUnit,
      variantActive: productVariants.isActive,
      productActive: products.isActive,
      productName: products.name,
      productSlug: products.slug,
      productId: products.id,
      vatRate: products.vatRate,
      pack: packagingUnits,
      onHand: stockLevels.onHand,
      reserved: stockLevels.reserved,
      restockDate: stockLevels.restockDate,
    })
    .from(cartItems)
    .innerJoin(productVariants, eq(productVariants.id, cartItems.variantId))
    .innerJoin(products, eq(products.id, productVariants.productId))
    .leftJoin(packagingUnits, eq(packagingUnits.variantId, cartItems.variantId))
    .leftJoin(stockLevels, eq(stockLevels.variantId, cartItems.variantId))
    .where(eq(cartItems.cartId, cartId))
    .orderBy(asc(cartItems.addedAt));
  const prices = await priceVariants(
    tx,
    cart.companyId,
    rows.map((r) => ({ variantId: r.variantId, quantity: r.quantity })),
  );
  const images = rows.length
    ? await tx
        .select({ productId: productMedia.productId, url: productMedia.url })
        .from(productMedia)
        .where(
          and(
            inArray(
              productMedia.productId,
              rows.map((r) => r.productId),
            ),
            eq(productMedia.sortOrder, 0),
          ),
        )
    : [];
  const items = rows.map((r) => {
    const price = prices.get(r.variantId);
    const available = Math.max(0, (r.onHand ?? 0) - (r.reserved ?? 0));
    const warnings: string[] = [];
    if (!r.variantActive || !r.productActive) warnings.push('Artikel nicht mehr lieferbar');
    if (!price) warnings.push('Kein Preis hinterlegt');
    if (r.quantity > available) {
      warnings.push(
        available === 0
          ? 'Derzeit nicht auf Lager' +
              (r.restockDate ? ' – erwartet ab ' + r.restockDate : '') +
              ', wird nachgeliefert'
          : 'Nur ' + available + ' sofort lieferbar, Rest wird nachgeliefert',
      );
    }
    return {
      id: r.id,
      variantId: r.variantId,
      sku: r.sku,
      name: r.productName + ' – ' + r.variantName,
      productSlug: r.productSlug,
      image: images.find((i) => i.productId === r.productId)?.url ?? null,
      baseUnit: r.baseUnit,
      quantity: r.quantity,
      packaging: r.pack ?? { unitName: 'Stück', quantityPerUnit: 1, minOrderQuantity: 1 },
      available,
      vatRate: r.vatRate,
      unitPriceCents: price?.unitPriceCents ?? null,
      basePriceCents: price?.basePriceCents ?? null,
      priceSource: price?.source ?? null,
      priceLabel: price?.label ?? null,
      lineNetCents: price ? price.unitPriceCents * r.quantity : 0,
      nextTier: price ? nextTier(price.tiers, r.quantity) : null,
      warnings,
    };
  });
  const sum = totals(items.filter((i) => i.unitPriceCents != null));
  return {
    id: cart.id,
    companyId: cart.companyId,
    onBehalfOfUserId: cart.onBehalfOfUserId,
    items,
    ...sum,
    itemCount: items.length,
  };
}

export interface AddResult {
  sku: string;
  status: 'added' | 'rounded' | 'not-found' | 'below-minimum' | 'invalid';
  quantity?: number;
  message: string;
}

/** Menge hinzufügen; Rundung auf VPE, Mindestmenge wird erzwungen. */
export async function addToCart(
  tx: DbOrTx,
  cartId: string,
  variantId: string,
  requested: number,
  replace = false,
): Promise<AddResult> {
  const [v] = await tx
    .select({ v: productVariants, active: products.isActive, pack: packagingUnits })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .leftJoin(packagingUnits, eq(packagingUnits.variantId, productVariants.id))
    .where(eq(productVariants.id, variantId));
  if (!v || !v.v.isActive || !v.active)
    return { sku: '', status: 'not-found', message: 'Artikel nicht gefunden.' };
  const [existing] = await tx
    .select()
    .from(cartItems)
    .where(and(eq(cartItems.cartId, cartId), eq(cartItems.variantId, variantId)));
  const target = replace ? requested : (existing?.quantity ?? 0) + requested;
  const pack = v.pack ?? { quantityPerUnit: 1, minOrderQuantity: 1, unitName: 'Stück' };
  const pk = applyPackaging(target, pack);
  if (!pk.ok) {
    return {
      sku: v.v.sku,
      status: pk.reason,
      message:
        pk.reason === 'below-minimum'
          ? 'Mindestbestellmenge: ' + pk.minimum + ' ' + v.v.baseUnit
          : 'Ungültige Menge',
    };
  }
  if (pk.quantity > 100_000) return { sku: v.v.sku, status: 'invalid', message: 'Menge zu groß.' };
  if (existing)
    await tx.update(cartItems).set({ quantity: pk.quantity }).where(eq(cartItems.id, existing.id));
  else await tx.insert(cartItems).values({ cartId, variantId, quantity: pk.quantity });
  await tx.update(carts).set({ updatedAt: new Date(), reminderSentAt: null }).where(eq(carts.id, cartId));
  if (pk.rounded) {
    return {
      sku: v.v.sku,
      status: 'rounded',
      quantity: pk.quantity,
      message:
        'Auf ' +
        pk.packages +
        ' ' +
        pack.unitName +
        ' à ' +
        pack.quantityPerUnit +
        ' ' +
        v.v.baseUnit +
        ' gerundet (' +
        pk.quantity +
        ' ' +
        v.v.baseUnit +
        ').',
    };
  }
  return { sku: v.v.sku, status: 'added', quantity: pk.quantity, message: 'Hinzugefügt.' };
}

export async function variantIdBySku(tx: DbOrTx, skus: string[]) {
  if (skus.length === 0) return new Map<string, string>();
  const rows = await tx
    .select({ id: productVariants.id, sku: productVariants.sku })
    .from(productVariants)
    .where(
      inArray(
        sql`upper(${productVariants.sku})`,
        skus.map((s) => s.toUpperCase()),
      ),
    );
  return new Map(rows.map((r) => [r.sku.toUpperCase(), r.id]));
}

/** CSV "Artikelnummer;Menge" (Komma, Semikolon oder Tab, optional mit Kopfzeile) */
export function parseOrderCsv(csv: string): { sku: string; quantity: number; line: number }[] {
  const out: { sku: string; quantity: number; line: number }[] = [];
  csv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .forEach((raw, idx) => {
      const line = raw.trim();
      if (!line) return;
      const [sku, qty] = line.split(/[;,\t]/).map((x) => x.trim().replace(/^"|"$/g, ''));
      if (!sku) return;
      const n = Number((qty ?? '1').replace(',', '.'));
      if (idx === 0 && Number.isNaN(n)) return; // Kopfzeile
      out.push({ sku, quantity: Number.isFinite(n) ? Math.round(n) : 0, line: idx + 1 });
    });
  return out.slice(0, 500);
}
