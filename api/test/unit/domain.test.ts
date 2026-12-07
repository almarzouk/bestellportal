import { describe, expect, it } from 'vitest';
import { checkApproval, fitsCredit, type ApprovalCheckInput } from '../../src/domain/approval.js';
import {
  assertTransition,
  canTransition,
  InvalidTransitionError,
  ORDER_STATUSES,
  TRANSITIONS,
} from '../../src/domain/order-state.js';
import { applyPackaging } from '../../src/domain/packaging.js';
import { totals, vatOf } from '../../src/lib/money.js';
import { parseCsv } from '../../src/modules/integration/import.service.js';

describe('Verpackungseinheiten (VPE) und Mindestmengen', () => {
  const karton = { quantityPerUnit: 12, minOrderQuantity: 24, unitName: 'Karton' };

  it('rundet auf volle VPE auf', () => {
    expect(applyPackaging(25, karton)).toEqual({ ok: true, quantity: 36, rounded: true, packages: 3 });
  });
  it('lässt passende Mengen unverändert', () => {
    expect(applyPackaging(24, karton)).toEqual({ ok: true, quantity: 24, rounded: false, packages: 2 });
  });
  it('lehnt Mengen unter der Mindestmenge ab', () => {
    expect(applyPackaging(12, karton)).toEqual({ ok: false, reason: 'below-minimum', minimum: 24 });
  });
  it('lehnt ungültige Mengen ab', () => {
    expect(applyPackaging(0, karton)).toMatchObject({ ok: false, reason: 'invalid' });
    expect(applyPackaging(2.5, karton)).toMatchObject({ ok: false, reason: 'invalid' });
  });
  it('Mindestmenge, die kein Vielfaches der VPE ist, wird auf volle VPE gerundet', () => {
    expect(applyPackaging(1, { quantityPerUnit: 6, minOrderQuantity: 10, unitName: 'Tray' })).toEqual({
      ok: false,
      reason: 'below-minimum',
      minimum: 12,
    });
  });
  it('Einzelstück ohne VPE', () => {
    expect(applyPackaging(7, { quantityPerUnit: 1, minOrderQuantity: 1, unitName: 'Stück' })).toMatchObject({
      quantity: 7,
      rounded: false,
    });
  });
});

describe('Freigaben', () => {
  const input = (o: Partial<ApprovalCheckInput> = {}): ApprovalCheckInput => ({
    orderNetCents: 100_000,
    costCenterId: 'kst-kueche',
    userOrderLimitCents: null,
    budget: null,
    rules: [],
    placedByApprover: false,
    ...o,
  });
  const rule = (o: Partial<ApprovalCheckInput['rules'][number]> = {}) => ({
    id: 'r1',
    name: 'Ab 2.500 €',
    costCenterId: null,
    minOrderCents: 250_000,
    whenBudgetExceeded: false,
    isActive: true,
    ...o,
  });

  it('keine Freigabe ohne Regeln und Limit', () => {
    expect(checkApproval(input()).required).toBe(false);
  });
  it('persönliches Bestelllimit', () => {
    const d = checkApproval(input({ userOrderLimitCents: 50_000 }));
    expect(d.required).toBe(true);
    expect(d.reasons[0]).toContain('Bestelllimit');
  });
  it('Regel nach Bestellwert (Grenze inklusive)', () => {
    expect(checkApproval(input({ orderNetCents: 249_999, rules: [rule()] })).required).toBe(false);
    const d = checkApproval(input({ orderNetCents: 250_000, rules: [rule()] }));
    expect(d).toMatchObject({ required: true, ruleId: 'r1' });
  });
  it('Regel nur für bestimmte Kostenstelle', () => {
    const r = rule({ costCenterId: 'kst-bar', minOrderCents: 1 });
    expect(checkApproval(input({ rules: [r] })).required).toBe(false);
    expect(checkApproval(input({ rules: [r], costCenterId: 'kst-bar' })).required).toBe(true);
  });
  it('Budgetüberschreitung', () => {
    const r = rule({ minOrderCents: null, whenBudgetExceeded: true });
    expect(
      checkApproval(input({ rules: [r], budget: { amountCents: 500_000, spentCents: 350_000 } })).required,
    ).toBe(false);
    const d = checkApproval(input({ rules: [r], budget: { amountCents: 500_000, spentCents: 450_000 } }));
    expect(d.required).toBe(true);
    expect(d.reasons[0]).toContain('Monatsbudget');
  });
  it('inaktive Regeln werden ignoriert', () => {
    expect(checkApproval(input({ rules: [rule({ isActive: false, minOrderCents: 1 })] })).required).toBe(
      false,
    );
  });
  it('Freigeber brauchen für eigene Bestellungen keine Freigabe', () => {
    expect(
      checkApproval(
        input({ placedByApprover: true, userOrderLimitCents: 1, rules: [rule({ minOrderCents: 1 })] }),
      ).required,
    ).toBe(false);
  });
  it('Kreditprüfung', () => {
    expect(fitsCredit(100_000, 60_000, 40_000)).toBe(true);
    expect(fitsCredit(100_000, 60_000, 40_001)).toBe(false);
  });
});

describe('Bestellstatus (Zustandsautomat)', () => {
  it('erlaubt den normalen Ablauf', () => {
    const path = [
      'pending_approval',
      'submitted',
      'confirmed',
      'partially_shipped',
      'shipped',
      'completed',
    ] as const;
    for (let i = 0; i < path.length - 1; i++) expect(canTransition(path[i]!, path[i + 1]!)).toBe(true);
  });
  it('verbietet Rücksprünge und Übergänge aus Endzuständen', () => {
    expect(canTransition('shipped', 'confirmed')).toBe(false);
    expect(canTransition('confirmed', 'submitted')).toBe(false);
    for (const end of ['completed', 'rejected', 'cancelled'] as const) {
      for (const to of ORDER_STATUSES) expect(canTransition(end, to)).toBe(false);
    }
  });
  it('nach dem Versand kann nicht mehr storniert werden', () => {
    expect(canTransition('partially_shipped', 'cancelled')).toBe(false);
    expect(canTransition('shipped', 'cancelled')).toBe(false);
  });
  it('assertTransition wirft einen typisierten Fehler', () => {
    expect(() => assertTransition('completed', 'submitted')).toThrow(InvalidTransitionError);
  });
  it('jeder Zielstatus ist ein bekannter Status', () => {
    for (const targets of Object.values(TRANSITIONS))
      for (const t of targets) expect(ORDER_STATUSES).toContain(t);
  });
});

describe('Beträge und Umsatzsteuer', () => {
  it('rechnet in Cent mit kaufmännischer Rundung', () => {
    expect(vatOf(1005, 19)).toBe(191);
    expect(vatOf(1000, 7)).toBe(70);
  });
  it('trennt 7 % und 19 %', () => {
    const t = totals([
      { lineNetCents: 10_000, vatRate: 19 },
      { lineNetCents: 5_000, vatRate: 7 },
      { lineNetCents: 2_000, vatRate: 19 },
    ]);
    expect(t).toMatchObject({ netCents: 17_000, vatCents: 2_280 + 350, grossCents: 19_630 });
    expect(t.breakdown).toEqual([
      { rate: 19, netCents: 12_000, vatCents: 2_280 },
      { rate: 7, netCents: 5_000, vatCents: 350 },
    ]);
  });
});

describe('CSV-Import', () => {
  it('erkennt Semikolon, Anführungszeichen und BOM', () => {
    expect(parseCsv('﻿sku;menge\r\nNG-1;"12"\n"NG;2";3\n\n')).toEqual([
      ['sku', 'menge'],
      ['NG-1', '12'],
      ['NG;2', '3'],
    ]);
  });
  it('erkennt Komma als Trennzeichen', () => {
    expect(parseCsv('sku,menge\nNG-1,4')).toEqual([
      ['sku', 'menge'],
      ['NG-1', '4'],
    ]);
  });
});
