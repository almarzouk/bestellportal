"use client";

import { useQuery } from "@tanstack/react-query";
import { Calculator, CheckCircle2, Megaphone, Plus, Tags } from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { DataTable } from "@/components/app/data-table";
import { ActionDialog, Field, selectClass, SubmitButton, useAction } from "@/components/app/form";
import { PageHeader, Panel, ToneBadge } from "@/components/app/page";
import { EmptyState, QueryView } from "@/components/app/states";
import { UrlTabs, useTab } from "@/components/app/url-tabs";
import type { CustomerListItem } from "@/components/customers/customers";
import { VariantSearch, type VariantHit } from "@/components/shop/variant-search";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, type Paged } from "@/lib/api";
import { addDaysIso, fmtDate, money, number, todayIso } from "@/lib/format";
import { PRICE_SOURCE, type Tone } from "@/lib/labels";
import { hasRole, useSession } from "@/lib/session";
import type { Category } from "@/lib/types";
import { cn } from "@/lib/utils";

interface PriceList {
  id: string;
  code: string;
  name: string;
  isDefault: boolean;
  itemCount: number;
  customerCount: number;
}

interface Promotion {
  id: string;
  name: string;
  discountPercent: number | null;
  fixedPriceCents: number | null;
  validFrom: string;
  validTo: string;
  isActive: boolean;
  sku: string | null;
  categoryName: string | null;
  state: "inactive" | "expired" | "scheduled" | "running";
}

interface Explain {
  candidates: {
    vatRate: number;
    listPriceCents: number;
    tiers: { minQuantity: number; priceCents: number }[];
    customerPriceCents: number | null;
    contract: { priceCents: number; validTo: string | null } | null;
    promotion: { name: string; discountPercent: number | null; fixedPriceCents: number | null } | null;
  };
  result: { unitPriceCents: number; source: string; basePriceCents: number; baseSource: string; label: string };
}

const PROMO_STATE: Record<Promotion["state"], { label: string; tone: Tone }> = {
  running: { label: "läuft", tone: "success" },
  scheduled: { label: "geplant", tone: "info" },
  expired: { label: "beendet", tone: "neutral" },
  inactive: { label: "pausiert", tone: "neutral" },
};

function PriceLists() {
  const q = useQuery({ queryKey: ["price-lists"], queryFn: () => api<PriceList[]>("/admin/pricing/price-lists") });
  return (
    <QueryView query={q} empty={<EmptyState icon={Tags} title="Keine Preislisten" />}>
      {(lists) => (
        <DataTable
          caption="Preislisten"
          rows={lists}
          rowKey={(l) => l.id}
          columns={[
            { key: "name", header: "Preisliste", primary: true, cell: (l) => <span className="font-medium">{l.name}</span> },
            { key: "code", header: "Code", cell: (l) => <span className="font-mono text-xs">{l.code}</span> },
            { key: "items", header: "Positionen", align: "right", cell: (l) => number(l.itemCount) },
            { key: "customers", header: "Kunden", align: "right", cell: (l) => (l.isDefault ? "alle übrigen" : number(l.customerCount)) },
            { key: "def", header: "", cell: (l) => (l.isDefault ? <ToneBadge tone="primary">Standard</ToneBadge> : null) },
          ]}
        />
      )}
    </QueryView>
  );
}

function flatten(cats: Category[], depth = 0): { id: string; label: string }[] {
  return cats.flatMap((c) => [{ id: c.id, label: `${"  ".repeat(depth)}${c.name}` }, ...flatten(c.children ?? [], depth + 1)]);
}

function NewPromotion() {
  const [open, setOpen] = useState(false);
  const cats = useQuery({ queryKey: ["categories"], queryFn: () => api<Category[]>("/catalog/categories"), enabled: open });
  const [variant, setVariant] = useState<VariantHit | null>(null);
  const [f, setF] = useState({ name: "", target: "category", categoryId: "", percent: "10", from: todayIso(), to: addDaysIso(14) });
  const save = useAction(
    () =>
      api("/admin/pricing/promotions", {
        method: "POST",
        body: {
          name: f.name.trim(),
          categoryId: f.target === "category" ? f.categoryId : null,
          variantId: f.target === "variant" ? variant?.id : null,
          discountPercent: Number(f.percent),
          validFrom: new Date(f.from + "T00:00:00").toISOString(),
          validTo: new Date(f.to + "T23:59:59").toISOString(),
        },
      }),
    { success: "Aktion angelegt.", invalidate: [["promotions"]], onSuccess: () => setOpen(false) },
  );
  const valid = f.name.trim().length >= 2 && Number(f.percent) >= 1 && Number(f.percent) <= 90 && f.to >= f.from && (f.target === "category" ? !!f.categoryId : !!variant);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus /> Neue Aktion
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Befristete Aktion</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) save.mutate();
          }}
        >
          <Field label="Name (sichtbar für Kunden)" htmlFor="pr-name" required>
            <Input id="pr-name" maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="z. B. Frühjahrsputz −15 %" />
          </Field>
          <Field label="Gilt für" htmlFor="pr-target">
            <select id="pr-target" className={selectClass} value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })}>
              <option value="category">eine Kategorie</option>
              <option value="variant">einen Artikel</option>
            </select>
          </Field>
          {f.target === "category" ? (
            <Field label="Kategorie" htmlFor="pr-cat" required>
              <select id="pr-cat" className={selectClass} value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>
                <option value="">bitte wählen</option>
                {flatten(cats.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <div>
              <VariantSearch onSelect={setVariant} placeholder="Artikel suchen" />
              {variant && (
                <p className="mt-2 text-sm">
                  {variant.productName} – {variant.name} <span className="text-muted-foreground tabular">({variant.sku})</span>
                </p>
              )}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Rabatt (%)" htmlFor="pr-pct" required>
              <Input id="pr-pct" type="number" min={1} max={90} value={f.percent} onChange={(e) => setF({ ...f, percent: e.target.value })} />
            </Field>
            <Field label="Von" htmlFor="pr-from" required>
              <Input id="pr-from" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
            </Field>
            <Field label="Bis" htmlFor="pr-to" required>
              <Input id="pr-to" type="date" min={f.from} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Abbrechen
            </Button>
            <SubmitButton pending={save.isPending} disabled={!valid}>
              Anlegen
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Promotions() {
  const me = useSession();
  const admin = hasRole(me, "admin");
  const q = useQuery({ queryKey: ["promotions"], queryFn: () => api<Promotion[]>("/admin/pricing/promotions") });
  const end = useAction((id: string) => api(`/admin/pricing/promotions/${id}`, { method: "PATCH", body: { isActive: false } }), { success: "Aktion beendet.", invalidate: [["promotions"]] });
  return (
    <>
      {admin && (
        <div className="mb-4 flex justify-end">
          <NewPromotion />
        </div>
      )}
      <QueryView query={q} empty={<EmptyState icon={Megaphone} title="Keine Aktionen" />}>
        {(list) => (
          <DataTable
            caption="Aktionen"
            rows={list}
            rowKey={(p) => p.id}
            columns={[
              { key: "name", header: "Aktion", primary: true, cell: (p) => <span className="font-medium">{p.name}</span> },
              { key: "target", header: "Gilt für", cell: (p) => (p.categoryName ? `Kategorie ${p.categoryName}` : <span className="tabular">{p.sku}</span>) },
              { key: "discount", header: "Rabatt", align: "right", cell: (p) => (p.discountPercent ? `−${p.discountPercent} %` : `Festpreis ${money(p.fixedPriceCents)}`) },
              { key: "period", header: "Zeitraum", cell: (p) => `${fmtDate(p.validFrom)} – ${fmtDate(p.validTo)}` },
              { key: "state", header: "Status", cell: (p) => <ToneBadge tone={PROMO_STATE[p.state].tone}>{PROMO_STATE[p.state].label}</ToneBadge> },
              {
                key: "act",
                header: <span className="sr-only">Aktionen</span>,
                align: "right",
                cell: (p) =>
                  admin && (p.state === "running" || p.state === "scheduled") ? (
                    <ActionDialog
                      trigger={
                        <Button variant="outline" size="sm">
                          Beenden
                        </Button>
                      }
                      title="Aktion beenden?"
                      description={`„${p.name}“ gilt ab sofort nicht mehr. Bereits bestellte Preise bleiben unverändert.`}
                      confirmLabel="Beenden"
                      destructive
                      onConfirm={() => end.mutateAsync(p.id)}
                      pending={end.isPending}
                    />
                  ) : null,
              },
            ]}
          />
        )}
      </QueryView>
    </>
  );
}

function CustomerSelect({ value, onChange }: { value: CustomerListItem | null; onChange: (c: CustomerListItem) => void }) {
  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(term.trim()), 250);
    return () => clearTimeout(t);
  }, [term]);
  const q = useQuery({
    queryKey: ["customers", "select", debounced],
    queryFn: () => api<Paged<CustomerListItem>>("/customers", { query: { q: debounced, pageSize: 6, status: "active" } }),
    enabled: debounced.length >= 2,
  });
  return (
    <div>
      <Input id="ex-c" value={term} onChange={(e) => setTerm(e.target.value)} placeholder={value ? value.name : "Kunde suchen (Name oder Nummer)"} />
      {debounced.length >= 2 && (q.data?.items.length ?? 0) > 0 && (
        <ul className="mt-1 rounded-xl border bg-popover p-1 shadow-[var(--shadow-pop)]">
          {q.data!.items.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="w-full rounded-lg px-3 py-1.5 text-left text-sm hover:bg-accent"
                onClick={() => {
                  onChange(c);
                  setTerm("");
                }}
              >
                {c.name} <span className="text-xs text-muted-foreground">{c.customerNumber}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Explainer() {
  const [customer, setCustomer] = useState<CustomerListItem | null>(null);
  const [variant, setVariant] = useState<VariantHit | null>(null);
  const [qty, setQty] = useState("1");
  const q = useQuery({
    queryKey: ["explain", customer?.id, variant?.id, qty],
    queryFn: () => api<Explain>("/admin/pricing/explain", { query: { companyId: customer!.id, variantId: variant!.id, qty: Math.max(1, Math.floor(Number(qty) || 1)) } }),
    enabled: !!customer && !!variant,
  });
  const rows = (e: Explain) => {
    const c = e.candidates;
    const n = Math.max(1, Math.floor(Number(qty) || 1));
    const tier = [...c.tiers].reverse().find((t) => n >= t.minQuantity);
    const promo = c.promotion ? (c.promotion.fixedPriceCents ?? Math.round(e.result.basePriceCents * (1 - (c.promotion.discountPercent ?? 0) / 100))) : null;
    return [
      { key: "list", label: "Listenpreis (Preisliste des Kunden)", cents: c.listPriceCents },
      { key: "tier", label: tier ? `Staffelpreis ab ${number(tier.minQuantity)}` : "Staffelpreis", cents: tier?.priceCents ?? null },
      { key: "customer", label: "Kundenpreis", cents: c.customerPriceCents },
      { key: "contract", label: "Vertragspreis", cents: c.contract?.priceCents ?? null },
      { key: "promotion", label: c.promotion ? `Aktion „${c.promotion.name}“` : "Aktion", cents: promo },
    ];
  };
  return (
    <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
      <Panel title="Preis prüfen" description="Welcher Preis gilt für diesen Kunden, Artikel und diese Menge – und warum?">
        <div className="space-y-4">
          <Field label="Kunde" htmlFor="ex-c">
            <CustomerSelect value={customer} onChange={setCustomer} />
          </Field>
          {customer && <p className="-mt-2 text-sm font-medium">{customer.name}</p>}
          <div>
            <p className="mb-1.5 text-sm font-medium">Artikel</p>
            <VariantSearch onSelect={setVariant} companyId={customer?.id} placeholder="Artikel oder Artikelnummer" />
            {variant && (
              <p className="mt-2 text-sm font-medium">
                {variant.productName} – {variant.name}
              </p>
            )}
          </div>
          <Field label="Menge" htmlFor="ex-q">
            <Input id="ex-q" type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} />
          </Field>
        </div>
      </Panel>
      <Panel title="Preisfindung">
        {!customer || !variant ? (
          <EmptyState icon={Calculator} title="Kunde und Artikel wählen" hint="Der günstigste gültige Preis gewinnt: Vertrag, Kundenpreis, Staffel, Aktion oder Liste." />
        ) : (
          <QueryView query={q}>
            {(e) => (
              <div className="space-y-4">
                <ul className="divide-y rounded-xl border">
                  {rows(e).map((r) => {
                    const win = e.result.source === r.key;
                    return (
                      <li key={r.key} className={cn("flex items-center justify-between gap-3 px-4 py-2.5 text-sm", win && "bg-success-soft")}>
                        <span className="flex items-center gap-2">
                          {win ? <CheckCircle2 className="size-4 text-success" aria-hidden /> : <span className="size-4" aria-hidden />}
                          {r.label}
                        </span>
                        <span className={cn("tabular", r.cents == null && "text-muted-foreground", win && "font-semibold")}>{r.cents == null ? "–" : money(r.cents)}</span>
                      </li>
                    );
                  })}
                </ul>
                <p className="text-sm">
                  Ergebnis: <span className="font-semibold tabular">{money(e.result.unitPriceCents)}</span> je Einheit netto ({PRICE_SOURCE[e.result.source] ?? e.result.source}), bei {number(Number(qty) || 1)} Einheiten{" "}
                  <span className="font-semibold tabular">{money(e.result.unitPriceCents * Math.max(1, Math.floor(Number(qty) || 1)))}</span>.
                </p>
              </div>
            )}
          </QueryView>
        )}
      </Panel>
    </div>
  );
}

function Inner() {
  const tab = useTab(["preisfindung", "aktionen", "preislisten"]);
  return (
    <>
      <UrlTabs
        current={tab}
        tabs={[
          { value: "preisfindung", label: "Preis prüfen" },
          { value: "aktionen", label: "Aktionen" },
          { value: "preislisten", label: "Preislisten" },
        ]}
      />
      {tab === "preisfindung" && <Explainer />}
      {tab === "aktionen" && <Promotions />}
      {tab === "preislisten" && <PriceLists />}
    </>
  );
}

export default function PricingPage() {
  return (
    <>
      <PageHeader title="Preise und Aktionen" description="Preislisten, befristete Aktionen und die Erklärung der Preisfindung für jeden Kunden." />
      <Suspense>
        <Inner />
      </Suspense>
    </>
  );
}
