import { describe, expect, it } from 'vitest';
import { nextTier, resolvePrice, type PriceCandidates } from '../../src/domain/pricing.js';

const base: PriceCandidates = {
  listPriceCents: 1000,
  tiers: [
    { minQuantity: 10, priceCents: 950 },
    { minQuantity: 50, priceCents: 900 },
  ],
  customerPriceCents: null,
  contract: null,
  promotion: null,
};

describe('Preisermittlung', () => {
  it('nimmt den Listenpreis bei kleiner Menge', () => {
    expect(resolvePrice(base, 1)).toMatchObject({ unitPriceCents: 1000, source: 'list' });
  });

  it('wählt die höchste erreichte Staffel', () => {
    expect(resolvePrice(base, 10)).toMatchObject({ unitPriceCents: 950, source: 'tier' });
    expect(resolvePrice(base, 49)).toMatchObject({ unitPriceCents: 950 });
    expect(resolvePrice(base, 50)).toMatchObject({ unitPriceCents: 900, label: 'Staffelpreis ab 50' });
  });

  it('ignoriert Staffeln, die teurer als der Listenpreis sind', () => {
    const r = resolvePrice({ ...base, tiers: [{ minQuantity: 5, priceCents: 1200 }] }, 10);
    expect(r).toMatchObject({ unitPriceCents: 1000, source: 'list' });
  });

  it('Kundenpreis schlägt Staffel und Liste', () => {
    const r = resolvePrice({ ...base, customerPriceCents: 980 }, 100);
    expect(r).toMatchObject({ unitPriceCents: 980, source: 'customer' });
  });

  it('Vertragspreis hat Vorrang vor allem anderen', () => {
    const r = resolvePrice(
      { ...base, customerPriceCents: 700, contract: { priceCents: 800, contractNumber: 'RV-1' } },
      100,
    );
    expect(r).toMatchObject({ unitPriceCents: 800, source: 'contract', label: 'Vertrag RV-1' });
  });

  it('wendet eine Aktion nur an, wenn sie günstiger ist', () => {
    const promo = { name: 'Winter', discountPercent: 15, fixedPriceCents: null };
    expect(resolvePrice({ ...base, promotion: promo }, 1)).toMatchObject({
      unitPriceCents: 850,
      source: 'promotion',
      basePriceCents: 1000,
      baseSource: 'list',
    });
    // Vertragspreis 800 ist günstiger als die Aktion (850) → Vertrag bleibt
    expect(
      resolvePrice({ ...base, promotion: promo, contract: { priceCents: 800, contractNumber: 'RV-1' } }, 1),
    ).toMatchObject({
      unitPriceCents: 800,
      source: 'contract',
    });
  });

  it('Festpreis-Aktion', () => {
    const r = resolvePrice(
      { ...base, promotion: { name: 'Restposten', discountPercent: null, fixedPriceCents: 500 } },
      1,
    );
    expect(r).toMatchObject({ unitPriceCents: 500, source: 'promotion', label: 'Aktion: Restposten' });
  });

  it('liefert null ohne jeden Preis', () => {
    expect(resolvePrice({ ...base, listPriceCents: null, tiers: [] }, 1)).toBeNull();
  });

  it('nennt die nächste Staffel als Hinweis', () => {
    expect(nextTier(base.tiers, 5)).toEqual({ minQuantity: 10, priceCents: 950 });
    expect(nextTier(base.tiers, 10)).toEqual({ minQuantity: 50, priceCents: 900 });
    expect(nextTier(base.tiers, 60)).toBeNull();
  });
});
