/**
 * Prüft, ob eine Bestellung freigegeben werden muss.
 * Gründe: persönliches Bestelllimit, Regel nach Bestellwert/Kostenstelle, Budget überschritten.
 */
export interface ApprovalRuleInput {
  id: string;
  name: string;
  costCenterId: string | null;
  minOrderCents: number | null;
  whenBudgetExceeded: boolean;
  isActive: boolean;
}

export interface ApprovalCheckInput {
  orderNetCents: number;
  costCenterId: string | null;
  userOrderLimitCents: number | null;
  /** null = keine Budgetplanung für diese Kostenstelle/Monat */
  budget: { amountCents: number; spentCents: number } | null;
  rules: ApprovalRuleInput[];
  /** Freigeber und Kundenadmins brauchen für eigene Bestellungen keine Freigabe */
  placedByApprover: boolean;
}

export interface ApprovalDecision {
  required: boolean;
  reasons: string[];
  ruleId: string | null;
}

const eur = (c: number) => (c / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });

export function checkApproval(i: ApprovalCheckInput): ApprovalDecision {
  if (i.placedByApprover) return { required: false, reasons: [], ruleId: null };
  const reasons: string[] = [];
  let ruleId: string | null = null;

  if (i.userOrderLimitCents != null && i.orderNetCents > i.userOrderLimitCents) {
    reasons.push(`Bestellwert über Ihrem Bestelllimit von ${eur(i.userOrderLimitCents)}`);
  }
  const budgetExceeded = i.budget != null && i.budget.spentCents + i.orderNetCents > i.budget.amountCents;

  for (const r of i.rules) {
    if (!r.isActive) continue;
    if (r.costCenterId && r.costCenterId !== i.costCenterId) continue;
    const byAmount = r.minOrderCents != null && i.orderNetCents >= r.minOrderCents;
    const byBudget = r.whenBudgetExceeded && budgetExceeded;
    if (byAmount) reasons.push(`Regel „${r.name}“: Bestellwert ab ${eur(r.minOrderCents!)}`);
    if (byBudget) {
      const rest = i.budget!.amountCents - i.budget!.spentCents;
      reasons.push(`Regel „${r.name}“: Monatsbudget überschritten (verfügbar ${eur(Math.max(0, rest))})`);
    }
    if ((byAmount || byBudget) && !ruleId) ruleId = r.id;
  }
  return { required: reasons.length > 0, reasons, ruleId };
}

/** Kreditprüfung: true, wenn der Auftrag in den Kreditrahmen passt */
export const fitsCredit = (limitCents: number, usedCents: number, orderGrossCents: number) =>
  usedCents + orderGrossCents <= limitCents;
