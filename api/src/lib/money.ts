/** Beträge werden durchgehend als ganze Cent (integer) geführt. */
export const vatOf = (netCents: number, ratePercent: number) => Math.round((netCents * ratePercent) / 100);

export function totals(lines: { lineNetCents: number; vatRate: number }[]) {
  const byRate = new Map<number, number>();
  for (const l of lines) byRate.set(l.vatRate, (byRate.get(l.vatRate) ?? 0) + l.lineNetCents);
  let net = 0;
  let vat = 0;
  const breakdown: { rate: number; netCents: number; vatCents: number }[] = [];
  for (const [rate, n] of [...byRate.entries()].sort((a, b) => b[0] - a[0])) {
    const v = vatOf(n, rate);
    net += n;
    vat += v;
    breakdown.push({ rate, netCents: n, vatCents: v });
  }
  return { netCents: net, vatCents: vat, grossCents: net + vat, breakdown };
}

export const formatEur = (cents: number) =>
  new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(cents / 100);
