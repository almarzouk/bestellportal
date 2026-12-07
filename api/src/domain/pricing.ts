/**
 * Preisermittlung – reine Funktion ohne Datenbankzugriff.
 *
 * Feste Rangfolge: Vertragspreis > Kundenpreis > Staffelpreis > Preisliste.
 * Eine laufende Aktion wird angewendet, wenn sie für den Kunden günstiger ist.
 */
export type PriceSource = 'contract' | 'customer' | 'tier' | 'list' | 'promotion';

export interface PriceCandidates {
  listPriceCents: number | null;
  /** Staffeln der Preisliste, beliebige Reihenfolge */
  tiers: { minQuantity: number; priceCents: number }[];
  customerPriceCents: number | null;
  contract: { priceCents: number; contractNumber: string } | null;
  promotion: { name: string; discountPercent: number | null; fixedPriceCents: number | null } | null;
}

export interface PriceResult {
  unitPriceCents: number;
  source: PriceSource;
  /** Preis vor Aktion (für Streichpreis-Anzeige) */
  basePriceCents: number;
  baseSource: Exclude<PriceSource, 'promotion'>;
  label: string;
}

export function resolvePrice(c: PriceCandidates, quantity: number): PriceResult | null {
  let base: { cents: number; source: Exclude<PriceSource, 'promotion'>; label: string } | null = null;

  if (c.contract) {
    base = {
      cents: c.contract.priceCents,
      source: 'contract',
      label: `Vertrag ${c.contract.contractNumber}`,
    };
  } else if (c.customerPriceCents != null) {
    base = { cents: c.customerPriceCents, source: 'customer', label: 'Ihr Kundenpreis' };
  } else {
    const tier = c.tiers
      .filter((t) => quantity >= t.minQuantity)
      .sort((a, b) => b.minQuantity - a.minQuantity)[0];
    if (tier && (c.listPriceCents == null || tier.priceCents < c.listPriceCents)) {
      base = { cents: tier.priceCents, source: 'tier', label: `Staffelpreis ab ${tier.minQuantity}` };
    } else if (c.listPriceCents != null) {
      base = { cents: c.listPriceCents, source: 'list', label: 'Listenpreis' };
    }
  }
  if (!base) return null;

  let unit = base.cents;
  let source: PriceSource = base.source;
  let label = base.label;
  if (c.promotion) {
    const promo =
      c.promotion.fixedPriceCents ??
      (c.promotion.discountPercent != null
        ? Math.round((c.listPriceCents ?? base.cents) * (1 - c.promotion.discountPercent / 100))
        : null);
    if (promo != null && promo < unit) {
      unit = promo;
      source = 'promotion';
      label = `Aktion: ${c.promotion.name}`;
    }
  }
  return { unitPriceCents: unit, source, basePriceCents: base.cents, baseSource: base.source, label };
}

/** Nächste Staffel, die für die aktuelle Menge noch nicht greift (Upsell-Hinweis) */
export function nextTier(tiers: PriceCandidates['tiers'], quantity: number) {
  return (
    tiers.filter((t) => t.minQuantity > quantity).sort((a, b) => a.minQuantity - b.minQuantity)[0] ?? null
  );
}
