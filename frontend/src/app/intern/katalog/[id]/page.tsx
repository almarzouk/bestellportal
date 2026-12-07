"use client";

import { useQuery } from "@tanstack/react-query";
import { Boxes, FileText } from "lucide-react";
import { use, useState } from "react";
import { Field, selectClass, SubmitButton, useAction } from "@/components/app/form";
import { KeyValues, PageHeader, Panel, ToneBadge } from "@/components/app/page";
import { QueryView } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { fmtDate, fmtDateTime, money, number, packLabel, todayIso } from "@/lib/format";
import { hasRole, useSession } from "@/lib/session";
import type { Category } from "@/lib/types";

interface AdminVariant {
  id: string;
  sku: string;
  name: string;
  ean: string | null;
  baseUnit: string;
  weightGrams: number | null;
  isActive: boolean;
  packaging: { unitName: string; quantityPerUnit: number; minOrderQuantity: number } | null;
  stock: { available: number; onHand: number; restockDate: string | null } | null;
  attributes: { code: string; name: string; unit: string | null; value: string }[];
  price: { basePriceCents: number; tiers: { minQuantity: number; priceCents: number }[] } | null;
}

interface AdminProductDetail {
  id: string;
  categoryId: string;
  slug: string;
  name: string;
  brand: string | null;
  description: string;
  vatRate: 7 | 19;
  isActive: boolean;
  updatedAt: string;
  breadcrumb: { id: string; name: string }[];
  media: { id: string; kind: string; url: string; alt: string | null }[];
  variants: AdminVariant[];
}

function flatten(cats: Category[], depth = 0): { id: string; label: string }[] {
  return cats.flatMap((c) => [{ id: c.id, label: `${"  ".repeat(depth)}${c.name}` }, ...flatten(c.children ?? [], depth + 1)]);
}

function StockDialog({ v, productId }: { v: AdminVariant; productId: string }) {
  const [open, setOpen] = useState(false);
  const [onHand, setOnHand] = useState(String(v.stock?.onHand ?? 0));
  const [restock, setRestock] = useState(v.stock?.restockDate ?? "");
  const save = useAction(() => api(`/admin/catalog/variants/${v.id}/stock`, { method: "PUT", body: { onHand: Math.max(0, Math.floor(Number(onHand))), restockDate: restock || null } }), {
    success: "Bestand gespeichert.",
    invalidate: [["admin-product", productId], ["admin-products"]],
    onSuccess: () => setOpen(false),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Boxes /> Bestand
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Bestand korrigieren</DialogTitle>
          <DialogDescription>
            {v.sku} · {v.name}. Reserviert für offene Bestellungen: {number((v.stock?.onHand ?? 0) - (v.stock?.available ?? 0))} {v.baseUnit}.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`Lagerbestand (${v.baseUnit})`} htmlFor="onhand" required>
              <Input id="onhand" type="number" min={0} value={onHand} onChange={(e) => setOnHand(e.target.value)} />
            </Field>
            <Field label="Nächster Wareneingang" htmlFor="restock">
              <Input id="restock" type="date" min={todayIso()} value={restock} onChange={(e) => setRestock(e.target.value)} />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Abbrechen
            </Button>
            <SubmitButton pending={save.isPending} disabled={!(Number(onHand) >= 0)}>
              Speichern
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MasterForm({ p }: { p: AdminProductDetail }) {
  const me = useSession();
  const admin = hasRole(me, "admin");
  const cats = useQuery({ queryKey: ["categories"], queryFn: () => api<Category[]>("/catalog/categories") });
  const [f, setF] = useState({ name: p.name, brand: p.brand ?? "", description: p.description, categoryId: p.categoryId, vatRate: p.vatRate, isActive: p.isActive });
  const save = useAction(
    () => api(`/admin/catalog/products/${p.id}`, { method: "PATCH", body: { ...f, brand: f.brand.trim() || null, name: f.name.trim() } }),
    { success: "Artikel gespeichert.", invalidate: [["admin-product", p.id], ["admin-products"]] },
  );
  return (
    <Panel title="Stammdaten" description={admin ? undefined : "Nur Admins können Stammdaten ändern."}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (f.name.trim().length >= 2) save.mutate();
        }}
      >
        <fieldset disabled={!admin} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Bezeichnung" htmlFor="p-name" required>
              <Input id="p-name" value={f.name} maxLength={160} onChange={(e) => setF({ ...f, name: e.target.value })} />
            </Field>
            <Field label="Marke" htmlFor="p-brand">
              <Input id="p-brand" value={f.brand} maxLength={80} onChange={(e) => setF({ ...f, brand: e.target.value })} />
            </Field>
            <Field label="Kategorie" htmlFor="p-cat" required>
              <select id="p-cat" className={selectClass} value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>
                {flatten(cats.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Umsatzsteuer" htmlFor="p-vat" required>
              <select id="p-vat" className={selectClass} value={f.vatRate} onChange={(e) => setF({ ...f, vatRate: Number(e.target.value) as 7 | 19 })}>
                <option value={19}>19 % (Regelsatz)</option>
                <option value={7}>7 % (ermäßigt, z. B. Lebensmittel)</option>
              </select>
            </Field>
          </div>
          <Field label="Beschreibung" htmlFor="p-desc">
            <Textarea id="p-desc" rows={4} maxLength={8000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} />
            Im Shop sichtbar (aktiv)
          </label>
        </fieldset>
        {admin && <SubmitButton pending={save.isPending}>Speichern</SubmitButton>}
      </form>
    </Panel>
  );
}

export default function AdminProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ["admin-product", id], queryFn: () => api<AdminProductDetail>(`/admin/catalog/products/${id}`) });
  return (
    <QueryView query={q}>
      {(p) => {
        const image = p.media.find((m) => m.kind === "image");
        const sheet = p.media.find((m) => m.kind === "datasheet");
        return (
          <>
            <PageHeader
              back={{ href: "/intern/katalog", label: "Katalog" }}
              title={p.name}
              meta={
                <>
                  {p.isActive ? <ToneBadge tone="success">aktiv</ToneBadge> : <ToneBadge tone="neutral">inaktiv</ToneBadge>}
                  <span className="text-sm text-muted-foreground">
                    {p.breadcrumb.map((b) => b.name).join(" › ")} · geändert {fmtDateTime(p.updatedAt)}
                  </span>
                </>
              }
              actions={
                sheet ? (
                  <Button asChild variant="outline">
                    <a href={sheet.url} target="_blank" rel="noreferrer">
                      <FileText /> Datenblatt
                    </a>
                  </Button>
                ) : undefined
              }
            />
            <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
              <div className="space-y-6">
                <MasterForm p={p} />
                <Panel title={`Varianten (${p.variants.length})`} bodyClassName="p-0">
                  <ul className="divide-y">
                    {p.variants.map((v) => {
                      const s = v.stock;
                      return (
                        <li key={v.id} className="grid gap-3 px-5 py-4 md:grid-cols-[1fr_auto] md:items-center">
                          <div className="min-w-0 space-y-1">
                            <p className="font-medium">
                              {v.name} {!v.isActive && <ToneBadge tone="neutral">inaktiv</ToneBadge>}
                            </p>
                            <p className="text-xs text-muted-foreground tabular">
                              {v.sku}
                              {v.ean && ` · EAN ${v.ean}`} · {packLabel(v.packaging?.unitName, v.packaging?.quantityPerUnit, v.baseUnit)}
                              {v.packaging && v.packaging.minOrderQuantity > v.packaging.quantityPerUnit && ` · Mindestmenge ${v.packaging.minOrderQuantity}`}
                            </p>
                            <p className="text-sm">
                              Listenpreis <span className="font-medium tabular">{money(v.price?.basePriceCents)}</span>
                              {v.price && v.price.tiers.length > 0 && (
                                <span className="text-muted-foreground"> · Staffeln {v.price.tiers.map((t) => `ab ${number(t.minQuantity)}: ${money(t.priceCents)}`).join(", ")}</span>
                              )}
                            </p>
                            {v.attributes.length > 0 && (
                              <p className="text-xs text-muted-foreground">{v.attributes.map((a) => `${a.name}: ${a.value}`).join(" · ")}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-3">
                            <div className="text-right text-sm">
                              <p className={s && s.available <= 0 ? "font-medium text-destructive" : "font-medium tabular"}>
                                {number(s?.available ?? 0)} verfügbar
                              </p>
                              <p className="text-xs text-muted-foreground tabular">
                                {number(s?.onHand ?? 0)} am Lager{s?.restockDate && ` · Zugang ${fmtDate(s.restockDate)}`}
                              </p>
                            </div>
                            <StockDialog v={v} productId={p.id} />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </Panel>
              </div>
              <div className="space-y-6">
                {image && (
                  <div className="overflow-hidden rounded-2xl border bg-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element -- lokale SVG-Illustration */}
                    <img src={image.url} alt={image.alt ?? p.name} className="aspect-[4/3] w-full object-cover" />
                  </div>
                )}
                <Panel title="Im Shop">
                  <KeyValues
                    items={[
                      ["Adresse", <span key="s" className="break-all">/katalog/{p.slug}</span>],
                      ["USt.", `${p.vatRate} %`],
                    ]}
                  />
                  <p className="mt-3 text-xs text-muted-foreground">Kundenspezifische Preise, Verträge und Aktionen pflegen Sie unter „Preise und Aktionen“.</p>
                </Panel>
              </div>
            </div>
          </>
        );
      }}
    </QueryView>
  );
}
