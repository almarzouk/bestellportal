export interface Packaging {
  quantityPerUnit: number;
  minOrderQuantity: number;
  unitName: string;
}

export type PackagingResult =
  | { ok: true; quantity: number; rounded: boolean; packages: number }
  | { ok: false; reason: 'below-minimum' | 'invalid'; minimum: number };

/**
 * Rundet eine gewünschte Menge (in Basiseinheiten) auf ein Vielfaches der
 * Verpackungseinheit auf. Unterhalb der Mindestbestellmenge wird abgelehnt.
 */
export function applyPackaging(requested: number, p: Packaging): PackagingResult {
  const per = Math.max(1, p.quantityPerUnit);
  const minimum = Math.max(per, Math.ceil(p.minOrderQuantity / per) * per);
  if (!Number.isInteger(requested) || requested <= 0) return { ok: false, reason: 'invalid', minimum };
  if (requested < p.minOrderQuantity) return { ok: false, reason: 'below-minimum', minimum };
  const quantity = Math.ceil(requested / per) * per;
  return { ok: true, quantity, rounded: quantity !== requested, packages: quantity / per };
}
