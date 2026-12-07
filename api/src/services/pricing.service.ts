import { and, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import type { DbOrTx } from '../db/client.js';
import {
  companies,
  contractPrices,
  customerPrices,
  priceListItems,
  priceLists,
  productVariants,
  products,
  promotions,
  tierPrices,
} from '../db/schema/index.js';
import { berlinDate } from '../lib/dates.js';
import { resolvePrice, type PriceCandidates, type PriceResult } from '../domain/pricing.js';

export interface PricedVariant extends PriceResult {
  variantId: string;
  vatRate: number;
  tiers: { minQuantity: number; priceCents: number }[];
}

async function priceListFor(tx: DbOrTx, companyId: string | null): Promise<string | null> {
  if (companyId) {
    const [c] = await tx
      .select({ pl: companies.priceListId })
      .from(companies)
      .where(eq(companies.id, companyId));
    if (c?.pl) return c.pl;
  }
  const [d] = await tx
    .select({ id: priceLists.id })
    .from(priceLists)
    .where(eq(priceLists.isDefault, true))
    .limit(1);
  return d?.id ?? null;
}

/**
 * Liefert die Kandidaten aller Preisquellen für mehrere Varianten in wenigen Abfragen.
 * companyId kommt immer aus der Sitzung, nie aus der Anfrage.
 */
export async function loadCandidates(tx: DbOrTx, companyId: string | null, variantIds: string[]) {
  const result = new Map<string, PriceCandidates & { vatRate: number }>();
  if (variantIds.length === 0) return result;
  const ids = [...new Set(variantIds)];
  const today = berlinDate();
  const now = new Date();
  const plId = await priceListFor(tx, companyId);

  const base = await tx
    .select({ id: productVariants.id, vatRate: products.vatRate, categoryId: products.categoryId })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .where(inArray(productVariants.id, ids));
  for (const b of base) {
    result.set(b.id, {
      vatRate: b.vatRate,
      listPriceCents: null,
      tiers: [],
      customerPriceCents: null,
      contract: null,
      promotion: null,
    });
  }

  const [list, tiers, cust, contracts, promos] = await Promise.all([
    plId
      ? tx
          .select()
          .from(priceListItems)
          .where(and(eq(priceListItems.priceListId, plId), inArray(priceListItems.variantId, ids)))
      : Promise.resolve([]),
    tx
      .select()
      .from(tierPrices)
      .where(
        and(
          inArray(tierPrices.variantId, ids),
          plId
            ? or(eq(tierPrices.priceListId, plId), isNull(tierPrices.priceListId))
            : isNull(tierPrices.priceListId),
        ),
      ),
    companyId
      ? tx
          .select()
          .from(customerPrices)
          .where(and(eq(customerPrices.companyId, companyId), inArray(customerPrices.variantId, ids)))
      : Promise.resolve([]),
    companyId
      ? tx
          .select()
          .from(contractPrices)
          .where(
            and(
              eq(contractPrices.companyId, companyId),
              inArray(contractPrices.variantId, ids),
              lte(contractPrices.validFrom, today),
              gte(contractPrices.validTo, today),
            ),
          )
      : Promise.resolve([]),
    tx
      .select()
      .from(promotions)
      .where(
        and(
          eq(promotions.isActive, true),
          lte(promotions.validFrom, now),
          gte(promotions.validTo, now),
          or(
            inArray(promotions.variantId, ids),
            inArray(
              promotions.categoryId,
              base.map((b) => b.categoryId),
            ),
          ),
        ),
      ),
  ]);

  for (const l of list) result.get(l.variantId)!.listPriceCents = l.priceCents;
  for (const t of tiers)
    result.get(t.variantId)?.tiers.push({ minQuantity: t.minQuantity, priceCents: t.priceCents });
  for (const c of cust) result.get(c.variantId)!.customerPriceCents = c.priceCents;
  for (const c of contracts) {
    const r = result.get(c.variantId)!;
    if (!r.contract || c.priceCents < r.contract.priceCents) {
      r.contract = { priceCents: c.priceCents, contractNumber: c.contractNumber };
    }
  }
  for (const b of base) {
    const r = result.get(b.id)!;
    const applicable = promos.filter((p) => p.variantId === b.id || p.categoryId === b.categoryId);
    // beste Aktion für den Kunden wählen
    let best: (typeof applicable)[number] | null = null;
    let bestPrice = Infinity;
    for (const p of applicable) {
      const ref = r.listPriceCents ?? Infinity;
      const price =
        p.fixedPriceCents ?? (p.discountPercent != null ? ref * (1 - p.discountPercent / 100) : Infinity);
      if (price < bestPrice) {
        bestPrice = price;
        best = p;
      }
    }
    if (best)
      r.promotion = {
        name: best.name,
        discountPercent: best.discountPercent,
        fixedPriceCents: best.fixedPriceCents,
      };
  }
  return result;
}

export async function priceVariants(
  tx: DbOrTx,
  companyId: string | null,
  lines: { variantId: string; quantity: number }[],
): Promise<Map<string, PricedVariant>> {
  const cands = await loadCandidates(
    tx,
    companyId,
    lines.map((l) => l.variantId),
  );
  const out = new Map<string, PricedVariant>();
  for (const l of lines) {
    const c = cands.get(l.variantId);
    if (!c) continue;
    const r = resolvePrice(c, l.quantity);
    if (r) out.set(l.variantId, { ...r, variantId: l.variantId, vatRate: c.vatRate, tiers: c.tiers });
  }
  return out;
}
