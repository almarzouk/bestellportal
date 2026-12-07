"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Search, UserRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { CreditAccount } from "@/lib/types";
import { toastError } from "@/components/app/form";
import { PageHeader, Panel } from "@/components/app/page";
import { EmptyState, LoadingState, QueryView } from "@/components/app/states";
import { UrlTabs, useTab } from "@/components/app/url-tabs";
import type { CustomerArea, CustomerDetail, CustomerListItem } from "@/components/customers/customers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, type Paged } from "@/lib/api";
import { useCart, qk } from "@/lib/queries";
import { CartView } from "./cart-view";
import { CheckoutForm, OrderPlaced, type OrderResult } from "./checkout-form";
import { QuickOrder } from "./quick-order";

/** Kundenwahl: setzt den Warenkorb-Kontext (Kunde + bestellende Person beim Kunden) */
function CustomerPicker({ area, onDone }: { area: CustomerArea; onDone?: () => void }) {
  const qc = useQueryClient();
  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(term.trim()), 250);
    return () => clearTimeout(t);
  }, [term]);
  const list = useQuery({
    queryKey: ["customers", "picker", debounced],
    queryFn: () => api<Paged<CustomerListItem>>("/customers", { query: { q: debounced || undefined, status: "active", pageSize: 12 } }),
    placeholderData: (p) => p,
  });
  const choose = async (id: string) => {
    try {
      const c = await api<CustomerDetail>(`/customers/${id}`);
      const buyer = c.contacts.find((u) => u.isActive && u.role !== "approver") ?? c.contacts.find((u) => u.isActive);
      if (!buyer) throw new Error("Für diesen Kunden ist kein aktiver Benutzer hinterlegt.");
      await api("/cart/context", { method: "POST", body: { companyId: c.id, onBehalfOfUserId: buyer.id } });
      await qc.invalidateQueries({ queryKey: qk.cart });
      onDone?.();
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <Panel title="Für welchen Kunden bestellen Sie?" description={area === "aussendienst" ? "Es erscheinen nur Ihnen zugeordnete Kunden." : "Preise, Adressen und Kreditrahmen des Kunden werden übernommen."}>
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Kundenname, Kundennummer oder Ort" className="pl-9" aria-label="Kunden suchen" autoFocus />
      </div>
      <QueryView query={list} empty={<EmptyState icon={Building2} title="Keine aktiven Kunden gefunden" />}>
        {(d) => (
          <ul className="grid gap-2 sm:grid-cols-2">
            {d.items.map((c) => (
              <li key={c.id} className="min-w-0">
                <button type="button" onClick={() => choose(c.id)} className="flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-left hover:border-primary/40 hover:bg-primary-soft/40">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                    <Building2 className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{c.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {c.customerNumber} · {c.city ?? "–"}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </QueryView>
    </Panel>
  );
}

export function OnBehalfOrder({ area }: { area: CustomerArea }) {
  const cart = useCart();
  const [switching, setSwitching] = useState(false);
  const companyId = cart.data?.companyId ?? null;
  const customer = useQuery({ queryKey: ["customer", companyId], queryFn: () => api<CustomerDetail>(`/customers/${companyId}`), enabled: !!companyId });
  const tab = useTab(["artikel", "warenkorb", "kasse"]);
  const base = `/${area}/bestellen`;
  const [placed, setPlaced] = useState<OrderResult | null>(null);

  if (placed) {
    return (
      <>
        <PageHeader title="Bestellung erfasst" description="Die Bestellung läuft im Namen des Kunden; er erhält die Auftragsbestätigung per E-Mail." />
        <OrderPlaced result={placed} orderHref={(id) => `/${area}/bestellungen/${id}`} continueHref={base} onContinue={() => setPlaced(null)} />
      </>
    );
  }
  if (cart.isPending) return <LoadingState />;
  if (!companyId || switching) {
    return (
      <>
        <PageHeader title="Bestellung erfassen" description="Telefonisch, per Fax oder beim Besuch – Sie bestellen im Namen des Kunden zu dessen Konditionen." />
        <CustomerPicker area={area} onDone={() => setSwitching(false)} />
        {switching && (
          <Button variant="ghost" className="mt-3" onClick={() => setSwitching(false)}>
            Abbrechen
          </Button>
        )}
      </>
    );
  }
  const c = customer.data;
  const credit: CreditAccount | null = c?.credit
    ? {
        limitCents: c.credit.limitCents,
        usedCents: c.credit.usedCents,
        availableCents: Math.max(0, c.credit.limitCents - c.credit.usedCents),
        utilization: c.credit.limitCents ? c.credit.usedCents / c.credit.limitCents : 0,
        openInvoicesCents: 0,
        overdueCents: 0,
        openInvoiceCount: 0,
        overdueInvoiceCount: 0,
        paymentTerm: c.paymentTerm ? { label: c.paymentTerm.label, netDays: 0, discountPercent: 0, discountDays: 0 } : null,
      }
    : null;
  const behalf = c?.contacts.find((u) => u.id === cart.data!.onBehalfOfUserId);
  return (
    <>
      <PageHeader
        title="Bestellung erfassen"
        meta={
          c ? (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="flex items-center gap-1.5 font-medium">
                <Building2 className="size-4 text-primary" aria-hidden />
                <Link href={`/${area}/kunden/${c.id}`} className="hover:underline">
                  {c.name}
                </Link>
                <span className="font-normal text-muted-foreground">({c.customerNumber})</span>
              </span>
              {behalf && (
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <UserRound className="size-4" aria-hidden /> im Namen von {behalf.name}
                </span>
              )}
            </span>
          ) : null
        }
        actions={
          <Button
            variant="outline"
            onClick={() => {
              if (cart.data!.items.length && !window.confirm("Kunden wechseln? Der aktuelle Warenkorb wird dabei geleert.")) return;
              setSwitching(true);
            }}
          >
            Kunde wechseln
          </Button>
        }
      />
      <UrlTabs
        current={tab}
        tabs={[
          { value: "artikel", label: "Artikel erfassen" },
          { value: "warenkorb", label: "Warenkorb", count: cart.data!.itemCount },
          { value: "kasse", label: "Abschließen" },
        ]}
      />
      {tab === "artikel" && <QuickOrder cartHref={`${base}?tab=warenkorb`} companyId={companyId} />}
      {tab === "warenkorb" && <CartView base="" checkoutHref={`${base}?tab=kasse`} title="Warenkorb des Kunden" />}
      {tab === "kasse" &&
        (customer.isPending ? (
          <LoadingState />
        ) : !c ? null : cart.data!.items.length === 0 ? (
          <EmptyState title="Der Warenkorb ist leer" hint="Erfassen Sie zuerst Artikel." />
        ) : (
          <CheckoutForm
            cart={cart.data!}
            addresses={c.addresses}
            costCenters={c.costCenters}
            credit={credit}
            onPlaced={setPlaced}
          />
        ))}
    </>
  );
}
