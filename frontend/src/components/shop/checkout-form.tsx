"use client";

import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, CreditCard, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { errorMessage, Field, selectClass, SubmitButton } from "@/components/app/form";
import { AddressBlock, Money, Panel, ProgressBar } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, newIdempotencyKey } from "@/lib/api";
import { addDaysIso, money } from "@/lib/format";
import { qk } from "@/lib/queries";
import type { Address, Cart, CostCenter, CreditAccount } from "@/lib/types";
import { CartSummary } from "./cart-view";

interface OrderResult {
  id: string;
  orderNumber: string;
  status: string;
  netCents: number;
  grossCents: number;
  approvalReasons: string[];
}

export type { OrderResult };

/** Bestätigung nach dem Absenden. Wird vom Elternteil gehalten, damit sie den geleerten Warenkorb überdauert. */
export function OrderPlaced({ result, orderHref, continueHref, onContinue }: { result: OrderResult; orderHref: (id: string) => string; continueHref: string; onContinue?: () => void }) {
    const waiting = result.status === "pending_approval";
    const hold = result.status === "credit_hold" || result.status === "awaiting_prepayment";
    const Icon = waiting ? Clock : hold ? ShieldAlert : CheckCircle2;
    return (
      <div className="mx-auto max-w-xl rounded-2xl border bg-card p-8 text-center shadow-[var(--shadow-card)]">
        <Icon className={`mx-auto size-12 ${waiting || hold ? "text-warning" : "text-success"}`} aria-hidden />
        <h2 className="mt-4 text-xl font-semibold">
          {waiting ? "Bestellung wartet auf Freigabe" : hold ? "Bestellung eingegangen – Prüfung nötig" : "Vielen Dank für Ihre Bestellung"}
        </h2>
        <p className="mt-1 text-muted-foreground">
          Bestellnummer <span className="font-medium text-foreground tabular">{result.orderNumber}</span> · {money(result.grossCents)} brutto
        </p>
        {waiting && (
          <ul className="mx-auto mt-4 max-w-md space-y-1 rounded-xl bg-warning-soft p-3 text-left text-sm text-warning">
            {result.approvalReasons.map((r) => (
              <li key={r}>• {r}</li>
            ))}
          </ul>
        )}
        {result.status === "credit_hold" && <p className="mt-3 text-sm text-muted-foreground">Der Kreditrahmen reicht nicht aus. Unser Innendienst meldet sich oder Sie wechseln in der Bestellung auf Vorkasse.</p>}
        {result.status === "awaiting_prepayment" && <p className="mt-3 text-sm text-muted-foreground">Bitte überweisen Sie den Betrag. Die Bankverbindung steht in der Auftragsbestätigung.</p>}
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button asChild>
            <Link href={orderHref(result.id)}>Bestellung ansehen</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={continueHref} onClick={onContinue}>
              Weiter einkaufen
            </Link>
          </Button>
        </div>
      </div>
    );
}

export function CheckoutForm({
  cart,
  addresses,
  costCenters,
  credit,
  defaultCostCenterId,
  onPlaced,
}: {
  cart: Cart;
  addresses: Address[];
  costCenters: CostCenter[];
  credit?: CreditAccount | null;
  defaultCostCenterId?: string | null;
  onPlaced: (r: OrderResult) => void;
}) {
  const qc = useQueryClient();
  const shipping = addresses.filter((a) => a.type === "shipping");
  const billing = addresses.filter((a) => a.type === "billing");
  const [form, setForm] = useState({
    shippingAddressId: (shipping.find((a) => a.isDefault) ?? shipping[0])?.id ?? "",
    billingAddressId: (billing.find((a) => a.isDefault) ?? billing[0])?.id ?? "",
    costCenterId: defaultCostCenterId ?? costCenters.find((c) => c.isActive)?.id ?? "",
    customerReference: "",
    requestedDeliveryDate: "",
    note: "",
    paymentMethod: "invoice" as "invoice" | "prepayment",
    acceptAgb: false,
  });
  // ein Schlüssel pro Checkout: doppeltes Klicken oder Netzwerk-Wiederholung erzeugt keine zweite Bestellung
  const idemKey = useMemo(() => newIdempotencyKey(), []);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const exceedsCredit = credit ? cart.grossCents > credit.availableCents : false;

  return (
    <form
      className="grid gap-6 lg:grid-cols-[1fr_340px]"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        if (!form.acceptAgb) return setError("Bitte bestätigen Sie die AGB.");
        setPending(true);
        try {
          const r = await api<OrderResult>("/orders", {
            method: "POST",
            idempotencyKey: idemKey,
            body: {
              shippingAddressId: form.shippingAddressId,
              billingAddressId: form.billingAddressId,
              costCenterId: form.costCenterId || null,
              customerReference: form.customerReference.trim() || null,
              requestedDeliveryDate: form.requestedDeliveryDate || null,
              note: form.note.trim() || null,
              paymentMethod: form.paymentMethod,
              acceptAgb: true,
            },
          });
          onPlaced(r);
          qc.invalidateQueries({ queryKey: qk.cart });
          qc.invalidateQueries({ queryKey: ["orders"] });
          qc.invalidateQueries({ queryKey: qk.credit });
          window.scrollTo({ top: 0 });
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setPending(false);
        }
      }}
    >
      <div className="space-y-6">
        <Panel title="Lieferung">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Lieferadresse" htmlFor="ship" required>
              <select id="ship" className={selectClass} value={form.shippingAddressId} onChange={(e) => set("shippingAddressId", e.target.value)}>
                {shipping.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label} – {a.city}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Wunschliefertermin" htmlFor="date" hint="Ohne Angabe: schnellstmöglich">
              <Input id="date" type="date" min={addDaysIso(1)} value={form.requestedDeliveryDate} onChange={(e) => set("requestedDeliveryDate", e.target.value)} />
            </Field>
            <div className="rounded-xl bg-muted/60 p-3 sm:col-span-2">
              <AddressBlock a={shipping.find((a) => a.id === form.shippingAddressId)} />
              {shipping.find((a) => a.id === form.shippingAddressId)?.deliveryNotes && (
                <p className="mt-1 text-xs text-muted-foreground">{shipping.find((a) => a.id === form.shippingAddressId)?.deliveryNotes}</p>
              )}
            </div>
          </div>
        </Panel>
        <Panel title="Rechnung und Zuordnung">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Rechnungsadresse" htmlFor="bill" required>
              <select id="bill" className={selectClass} value={form.billingAddressId} onChange={(e) => set("billingAddressId", e.target.value)}>
                {billing.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.recipient} – {a.city}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Kostenstelle" htmlFor="cc">
              <select id="cc" className={selectClass} value={form.costCenterId} onChange={(e) => set("costCenterId", e.target.value)}>
                <option value="">Keine</option>
                {costCenters
                  .filter((c) => c.isActive)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Ihre Bestellnummer / Referenz" htmlFor="ref" hint="Erscheint auf Lieferschein und Rechnung">
              <Input id="ref" maxLength={60} value={form.customerReference} onChange={(e) => set("customerReference", e.target.value)} />
            </Field>
            <Field label="Zahlungsart" htmlFor="pay">
              <select id="pay" className={selectClass} value={form.paymentMethod} onChange={(e) => set("paymentMethod", e.target.value as "invoice" | "prepayment")}>
                <option value="invoice">Auf Rechnung{credit?.paymentTerm ? ` (${credit.paymentTerm.label})` : ""}</option>
                <option value="prepayment">Vorkasse (Überweisung)</option>
              </select>
            </Field>
            <Field label="Hinweis zur Bestellung" htmlFor="note" className="sm:col-span-2">
              <Textarea id="note" rows={3} maxLength={1000} value={form.note} onChange={(e) => set("note", e.target.value)} placeholder="z. B. Anlieferung über Hintereingang" />
            </Field>
          </div>
        </Panel>
      </div>
      <div className="space-y-4">
        <CartSummary cart={cart}>
          {credit && form.paymentMethod === "invoice" && (
            <div className="space-y-1.5 rounded-xl bg-muted/60 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-medium"><CreditCard className="size-3.5" aria-hidden /> Kreditrahmen</span>
                <span className="tabular">{money(credit.availableCents)} frei</span>
              </div>
              <ProgressBar value={credit.utilization} tone={credit.utilization > 0.9 ? "danger" : credit.utilization > 0.75 ? "warning" : "primary"} label="Auslastung Kreditrahmen" />
              {exceedsCredit && <p className="text-warning">Die Bestellung übersteigt den freien Kreditrahmen und wird vom Innendienst geprüft.</p>}
            </div>
          )}
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 accent-[var(--primary)]" checked={form.acceptAgb} onChange={(e) => set("acceptAgb", e.target.checked)} />
            <span>
              Ich akzeptiere die{" "}
              <Link href="/agb" target="_blank" className="text-primary underline">
                AGB
              </Link>{" "}
              und bestelle als Unternehmer.
            </span>
          </label>
          {error && (
            <p role="alert" className="rounded-xl bg-destructive-soft px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          <SubmitButton pending={pending} className="w-full" size="lg">
            Zahlungspflichtig bestellen · <Money cents={cart.grossCents} />
          </SubmitButton>
        </CartSummary>
      </div>
    </form>
  );
}
