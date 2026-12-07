"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Building2, CheckCircle2, MapPin, NotebookPen, Settings2, ShoppingCart, UserCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BarChart } from "@/components/app/bar-chart";
import { DataTable, FilterSelect, Pagination, SearchBox, Toolbar, useListParams } from "@/components/app/data-table";
import { ActionDialog, Field, selectClass, SubmitButton, toastError, useAction } from "@/components/app/form";
import { KeyValues, Money, PageHeader, Panel, ProgressBar, StatusBadge, ToneBadge } from "@/components/app/page";
import { EmptyState, QueryView } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, type Paged } from "@/lib/api";
import { centsToInput, fmtDate, fmtDateTime, fmtMonth, money, parseEuro, percent, todayIso } from "@/lib/format";
import { COMPANY_ROLE, COMPANY_STATUS, ORDER_STATUS, QUOTE_STATUS } from "@/lib/labels";
import { qk } from "@/lib/queries";
import type { Address } from "@/lib/types";

export type CustomerArea = "intern" | "aussendienst";

export interface CustomerListItem {
  id: string;
  customerNumber: string;
  name: string;
  industry: string | null;
  status: string;
  createdAt: string;
  priceList: string | null;
  limitCents: number | null;
  usedCents: number | null;
  city: string | null;
  rep: string | null;
  revenue12mCents: number;
  lastOrderAt: string | null;
}

export interface Visit {
  id: string;
  companyId: string;
  visitedAt: string;
  subject: string;
  body: string;
  followUpDate: string | null;
  companyName?: string;
  repName?: string;
}

export interface CustomerDetail {
  id: string;
  customerNumber: string;
  name: string;
  legalForm: string | null;
  vatId: string | null;
  commercialRegister: string | null;
  industry: string | null;
  email: string;
  phone: string | null;
  status: string;
  priceListId: string | null;
  paymentTermId: string | null;
  notes: string | null;
  createdAt: string;
  activatedAt: string | null;
  credit: { limitCents: number; usedCents: number } | null;
  priceList: { id: string; name: string } | null;
  paymentTerm: { id: string; label: string } | null;
  contacts: { id: string; name: string; email: string; phone: string | null; role: string; jobTitle: string | null; isActive: boolean; lastLoginAt: string | null }[];
  addresses: Address[];
  costCenters: { id: string; code: string; name: string; isActive: boolean }[];
  recentOrders: { id: string; orderNumber: string; status: string; netCents: number; createdAt: string }[];
  reps: { id: string; name: string; since: string }[];
  visits: Visit[];
  openQuotes: { id: string; quoteNumber: string; status: string; validUntil: string; netCents: number }[];
  monthlyRevenue: { month: string; netCents: number }[];
}

/* ------------------------------------------------------------------ Liste */

export function CustomerList({ area }: { area: CustomerArea }) {
  const params = useListParams();
  const query = { page: params.page, pageSize: 20, q: params.get("q"), status: params.get("status"), nearLimit: params.get("limit") === "1" ? true : undefined };
  const q = useQuery({ queryKey: ["customers", query], queryFn: () => api<Paged<CustomerListItem>>("/customers", { query }), placeholderData: (p) => p });
  return (
    <>
      <Toolbar>
        <SearchBox value={params.get("q")} onChange={(v) => params.set({ q: v })} placeholder="Name, Kundennr., Ort oder E-Mail" />
        <FilterSelect label="Status" value={params.get("status")} onChange={(status) => params.set({ status })} options={Object.entries(COMPANY_STATUS).map(([value, s]) => ({ value, label: s.label }))} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={params.get("limit") === "1"} onChange={(e) => params.set({ limit: e.target.checked ? "1" : null })} />
          Kreditrahmen fast ausgeschöpft
        </label>
      </Toolbar>
      <QueryView query={q} empty={<EmptyState icon={Building2} title="Keine Kunden gefunden" hint={area === "aussendienst" ? "Ihnen sind keine passenden Kunden zugeordnet." : "Passen Sie Suche oder Filter an."} />}>
        {(d) => (
          <>
            <DataTable
              caption="Kunden"
              rows={d.items}
              rowKey={(c) => c.id}
              href={(c) => `/${area}/kunden/${c.id}`}
              columns={[
                {
                  key: "name",
                  header: "Kunde",
                  primary: true,
                  cell: (c) => (
                    <span className="block max-w-64">
                      <span className="block truncate">{c.name}</span>
                      <span className="block text-xs font-normal text-muted-foreground tabular">
                        {c.customerNumber} · {c.industry ?? "–"}
                        {c.city && <span className="2xl:hidden"> · {c.city}</span>}
                      </span>
                    </span>
                  ),
                },
                { key: "city", header: "Ort", hideOnMobile: true, className: "hidden 2xl:table-cell", cell: (c) => c.city ?? "–" },
                ...(area === "intern" ? [{ key: "rep", header: "Außendienst", hideOnMobile: true, cell: (c: CustomerListItem) => c.rep ?? <span className="text-muted-foreground">–</span> }] : []),
                {
                  key: "credit",
                  header: "Kredit genutzt",
                  hideOnMobile: true,
                  cell: (c) => {
                    const r = c.limitCents ? (c.usedCents ?? 0) / c.limitCents : 0;
                    return (
                      <span className="flex items-center gap-2">
                        <span className="h-1.5 w-16 overflow-hidden rounded-full bg-muted" aria-hidden>
                          <span className={`block h-full rounded-full ${r > 0.9 ? "bg-destructive" : r > 0.75 ? "bg-warning" : "bg-primary"}`} style={{ width: `${Math.min(100, r * 100)}%` }} />
                        </span>
                        <span className="text-xs tabular">{percent(r)}</span>
                      </span>
                    );
                  },
                },
                { key: "last", header: "Letzte Bestellung", hideOnMobile: true, className: "hidden lg:table-cell whitespace-nowrap", cell: (c) => fmtDate(c.lastOrderAt) },
                { key: "status", header: "Status", cell: (c) => <StatusBadge map={COMPANY_STATUS} value={c.status} /> },
                { key: "rev", header: "Umsatz 12 Mon.", align: "right", cell: (c) => <Money cents={c.revenue12mCents} strong /> },
              ]}
            />
            <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={(page) => params.set({ page }, false)} />
          </>
        )}
      </QueryView>
    </>
  );
}

/* ------------------------------------------------------------------ Konditionen (Innendienst) */

interface PriceList {
  id: string;
  name: string;
  isDefault: boolean;
}
interface PaymentTerm {
  id: string;
  label: string;
}
interface StaffUser {
  id: string;
  firstName: string;
  lastName: string;
  roles: string[];
  isActive: boolean;
}

function ConditionsDialog({ c, activate }: { c: CustomerDetail; activate?: boolean }) {
  const [open, setOpen] = useState(false);
  const lists = useQuery({ queryKey: ["price-lists"], queryFn: () => api<PriceList[]>("/admin/pricing/price-lists"), enabled: open });
  const terms = useQuery({ queryKey: ["payment-terms"], queryFn: () => api<PaymentTerm[]>("/admin/payment-terms"), enabled: open });
  const [f, setF] = useState({
    priceListId: c.priceListId ?? "",
    paymentTermId: c.paymentTermId ?? "",
    limit: centsToInput(c.credit?.limitCents ?? (activate ? 1000000 : 0)),
    notes: c.notes ?? "",
  });
  const priceListId = f.priceListId || lists.data?.find((l) => l.isDefault)?.id || "";
  const paymentTermId = f.paymentTermId || terms.data?.[0]?.id || "";
  const save = useAction(
    () =>
      activate
        ? api(`/customers/${c.id}/activate`, { method: "POST", body: { priceListId, paymentTermId, creditLimitCents: parseEuro(f.limit) ?? 0 } })
        : api(`/customers/${c.id}`, { method: "PATCH", body: { priceListId: priceListId || null, paymentTermId: paymentTermId || null, creditLimitCents: parseEuro(f.limit) ?? 0, notes: f.notes.trim() || null } }),
    { success: activate ? "Kunde freigeschaltet – Zugangsdaten wurden versendet." : "Konditionen gespeichert.", invalidate: [["customer", c.id], ["customers"]], onSuccess: () => setOpen(false) },
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {activate ? (
          <Button>
            <CheckCircle2 /> Prüfen und freischalten
          </Button>
        ) : (
          <Button variant="outline">
            <Settings2 /> Konditionen
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{activate ? "Kunde freischalten" : "Konditionen ändern"}</DialogTitle>
          <DialogDescription>{c.name}. Änderungen werden im Prüfprotokoll festgehalten.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field label="Preisliste" htmlFor="pl" required>
            <select id="pl" className={selectClass} value={priceListId} onChange={(e) => setF({ ...f, priceListId: e.target.value })}>
              {(lists.data ?? []).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                  {l.isDefault ? " (Standard)" : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Zahlungsbedingung" htmlFor="pt" required>
            <select id="pt" className={selectClass} value={paymentTermId} onChange={(e) => setF({ ...f, paymentTermId: e.target.value })}>
              {(terms.data ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Kreditrahmen (€)" htmlFor="limit" required>
            <Input id="limit" inputMode="decimal" value={f.limit} onChange={(e) => setF({ ...f, limit: e.target.value })} />
          </Field>
          {!activate && (
            <Field label="Interne Notiz" htmlFor="notes">
              <Textarea id="notes" rows={3} maxLength={4000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
            </Field>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Abbrechen
            </Button>
            <SubmitButton pending={save.isPending} disabled={!priceListId || !paymentTermId || parseEuro(f.limit) === null}>
              {activate ? "Freischalten" : "Speichern"}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RepsDialog({ c }: { c: CustomerDetail }) {
  const [open, setOpen] = useState(false);
  const staff = useQuery({ queryKey: ["admin-users", "field_sales"], queryFn: () => api<Paged<StaffUser>>("/admin/users", { query: { role: "field_sales", pageSize: 100 } }), enabled: open });
  const [sel, setSel] = useState<string[]>(c.reps.map((r) => r.id));
  const save = useAction(() => api(`/customers/${c.id}/reps`, { method: "PUT", body: { repIds: sel } }), {
    success: "Zuordnung gespeichert.",
    invalidate: [["customer", c.id], ["customers"]],
    onSuccess: () => setOpen(false),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <UserCheck /> Ändern
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Außendienst zuordnen</DialogTitle>
          <DialogDescription>Zugeordnete Mitarbeitende sehen den Kunden und können für ihn bestellen.</DialogDescription>
        </DialogHeader>
        <QueryView query={staff}>
          {(d) => (
            <ul className="max-h-72 space-y-1 overflow-y-auto">
              {d.items
                .filter((u) => u.isActive)
                .map((u) => (
                  <li key={u.id}>
                    <label className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-accent">
                      <input
                        type="checkbox"
                        className="size-4 accent-[var(--primary)]"
                        checked={sel.includes(u.id)}
                        onChange={(e) => setSel((s) => (e.target.checked ? [...s, u.id].slice(0, 5) : s.filter((x) => x !== u.id)))}
                      />
                      {u.firstName} {u.lastName}
                    </label>
                  </li>
                ))}
            </ul>
          )}
        </QueryView>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            Abbrechen
          </Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            Speichern
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ Besuchsbericht (Außendienst) */

export function VisitDialog({ companyId, trigger }: { companyId: string; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ visitedAt: todayIso(), subject: "", body: "", followUpDate: "" });
  const save = useAction(
    () =>
      api("/rep/visit-notes", {
        method: "POST",
        body: { companyId, visitedAt: f.visitedAt, subject: f.subject.trim(), body: f.body.trim(), followUpDate: f.followUpDate || null },
      }),
    {
      success: "Besuchsbericht gespeichert.",
      invalidate: [["customer", companyId], ["visits"], ["rep-dashboard"]],
      onSuccess: () => {
        setOpen(false);
        setF({ visitedAt: todayIso(), subject: "", body: "", followUpDate: "" });
      },
    },
  );
  const valid = f.subject.trim().length >= 3 && f.body.trim().length >= 3;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Besuchsbericht</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) save.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Besuch am" htmlFor="v-date" required>
              <Input id="v-date" type="date" max={todayIso()} value={f.visitedAt} onChange={(e) => setF({ ...f, visitedAt: e.target.value })} />
            </Field>
            <Field label="Wiedervorlage" htmlFor="v-follow">
              <Input id="v-follow" type="date" min={todayIso()} value={f.followUpDate} onChange={(e) => setF({ ...f, followUpDate: e.target.value })} />
            </Field>
          </div>
          <Field label="Thema" htmlFor="v-subject" required>
            <Input id="v-subject" maxLength={120} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} placeholder="z. B. Neue Saisonkarte besprochen" />
          </Field>
          <Field label="Notizen" htmlFor="v-body" required>
            <Textarea id="v-body" rows={5} maxLength={4000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Abbrechen
            </Button>
            <SubmitButton pending={save.isPending} disabled={!valid}>
              Speichern
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Innen-/Außendienst: Warenkorb auf diesen Kunden umstellen und zum Bestellen wechseln */
export function OrderForCustomerButton({ c, area }: { c: CustomerDetail; area: CustomerArea }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [pending, setPending] = useState(false);
  const buyer = c.contacts.find((u) => u.isActive && u.role !== "approver") ?? c.contacts.find((u) => u.isActive);
  if (c.status !== "active" || !buyer) return null;
  return (
    <Button
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          await api("/cart/context", { method: "POST", body: { companyId: c.id, onBehalfOfUserId: buyer.id } });
          await qc.invalidateQueries({ queryKey: qk.cart });
          router.push(`/${area}/bestellen`);
        } catch (e) {
          toastError(e);
          setPending(false);
        }
      }}
    >
      <ShoppingCart /> Für Kunden bestellen
    </Button>
  );
}

/* ------------------------------------------------------------------ Detail */

export function CustomerDetailView({ id, area }: { id: string; area: CustomerArea }) {
  const q = useQuery({ queryKey: ["customer", id], queryFn: () => api<CustomerDetail>(`/customers/${id}`) });
  const block = useAction((v: { blocked: boolean; reason: string }) => api(`/customers/${id}/block`, { method: "POST", body: v }), {
    success: "Status geändert.",
    invalidate: [["customer", id], ["customers"]],
  });
  const staff = area === "intern";
  return (
    <QueryView query={q}>
      {(c) => {
        const used = c.credit?.usedCents ?? 0;
        const limit = c.credit?.limitCents ?? 0;
        const ratio = limit ? used / limit : 0;
        return (
          <>
            <PageHeader
              back={{ href: `/${area}/kunden`, label: "Alle Kunden" }}
              title={c.name}
              meta={
                <>
                  <StatusBadge map={COMPANY_STATUS} value={c.status} />
                  <span className="text-sm text-muted-foreground">
                    {c.customerNumber} · {c.industry ?? "–"} · Kunde seit {fmtDate(c.activatedAt ?? c.createdAt)}
                  </span>
                </>
              }
              actions={
                <>
                  {staff && c.status === "pending" && <ConditionsDialog c={c} activate />}
                  {staff && c.status !== "pending" && <ConditionsDialog c={c} />}
                  {staff && c.status !== "pending" && (
                    <ActionDialog
                      trigger={
                        <Button variant="outline" className={c.status === "active" ? "text-destructive" : undefined}>
                          <Ban /> {c.status === "blocked" ? "Entsperren" : "Sperren"}
                        </Button>
                      }
                      title={c.status === "blocked" ? "Kunden entsperren?" : "Kunden sperren?"}
                      description={c.status === "blocked" ? "Alle Benutzer können sich wieder anmelden und bestellen." : "Benutzer können sich nicht mehr anmelden. Offene Bestellungen bleiben bestehen."}
                      confirmLabel={c.status === "blocked" ? "Entsperren" : "Sperren"}
                      destructive={c.status !== "blocked"}
                      reason={{ label: "Grund", required: true }}
                      onConfirm={(reason) => block.mutateAsync({ blocked: c.status !== "blocked", reason })}
                      pending={block.isPending}
                    />
                  )}
                  {!staff && (
                    <VisitDialog
                      companyId={c.id}
                      trigger={
                        <Button variant="outline">
                          <NotebookPen /> Besuchsbericht
                        </Button>
                      }
                    />
                  )}
                  <OrderForCustomerButton c={c} area={area} />
                </>
              }
            />
            <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
              <div className="space-y-6">
                <Panel title="Umsatz je Monat" description="Netto, letzte 12 Monate">
                  {c.monthlyRevenue.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Noch keine Umsätze.</p>
                  ) : (
                    <BarChart
                      title={`Umsatz ${c.name} je Monat`}
                      valueLabel="Umsatz netto"
                      format={(v) => money(Math.round(v * 100))}
                      height={160}
                      data={c.monthlyRevenue.map((m) => ({ label: fmtMonth(m.month), short: fmtMonth(m.month).slice(0, 3), value: m.netCents / 100 }))}
                    />
                  )}
                </Panel>
                <Panel
                  title="Letzte Bestellungen"
                  bodyClassName="p-0"
                  actions={
                    staff ? (
                      <Button asChild variant="ghost" size="sm">
                        <Link href={`/intern/bestellungen?q=${encodeURIComponent(c.customerNumber)}`}>Alle</Link>
                      </Button>
                    ) : undefined
                  }
                >
                  {c.recentOrders.length === 0 ? (
                    <p className="p-5 text-sm text-muted-foreground">Noch keine Bestellungen.</p>
                  ) : (
                    <ul className="divide-y">
                      {c.recentOrders.map((o) => (
                        <li key={o.id}>
                          <Link href={`/${area}/bestellungen/${o.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-muted/50">
                            <span>
                              <span className="block font-medium tabular">{o.orderNumber}</span>
                              <span className="text-xs text-muted-foreground">{fmtDate(o.createdAt)}</span>
                            </span>
                            <span className="text-right">
                              <span className="block font-medium tabular">{money(o.netCents)}</span>
                              <StatusBadge map={ORDER_STATUS} value={o.status} />
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
                <Panel
                  title="Besuchsberichte"
                  bodyClassName="p-0"
                  actions={
                    !staff ? (
                      <VisitDialog
                        companyId={c.id}
                        trigger={
                          <Button size="sm" variant="outline">
                            <NotebookPen /> Neu
                          </Button>
                        }
                      />
                    ) : undefined
                  }
                >
                  {c.visits.length === 0 ? (
                    <p className="p-5 text-sm text-muted-foreground">Noch keine Besuche dokumentiert.</p>
                  ) : (
                    <ul className="divide-y">
                      {c.visits.map((v) => (
                        <li key={v.id} className="px-5 py-3">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <p className="font-medium">{v.subject}</p>
                            <span className="text-xs text-muted-foreground">
                              {fmtDate(v.visitedAt)}
                              {v.repName && ` · ${v.repName}`}
                            </span>
                          </div>
                          <p className="mt-1 text-sm whitespace-pre-line text-muted-foreground">{v.body}</p>
                          {v.followUpDate && <ToneBadge tone="info" className="mt-2">Wiedervorlage {fmtDate(v.followUpDate)}</ToneBadge>}
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
              </div>
              <div className="space-y-6">
                <Panel title="Konditionen">
                  <ProgressBar value={Math.min(1, ratio)} tone={ratio > 0.9 ? "danger" : ratio > 0.75 ? "warning" : "primary"} label={`Kreditrahmen ${percent(ratio)} genutzt`} />
                  <p className="mt-2 mb-4 text-sm tabular">
                    {money(used)} von {money(limit)}
                  </p>
                  <KeyValues
                    items={[
                      ["Preisliste", c.priceList?.name ?? "Standard"],
                      ["Zahlungsbedingung", c.paymentTerm?.label ?? "–"],
                      ["USt-IdNr.", c.vatId ?? "–"],
                      ["Register", c.commercialRegister ?? "–"],
                      ["E-Mail", c.email],
                      ["Telefon", c.phone ?? "–"],
                    ]}
                  />
                  {c.notes && <p className="mt-4 rounded-xl bg-muted p-3 text-sm whitespace-pre-line">{c.notes}</p>}
                </Panel>
                <Panel title="Außendienst" actions={staff ? <RepsDialog c={c} /> : undefined}>
                  {c.reps.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nicht zugeordnet.</p>
                  ) : (
                    <ul className="space-y-1 text-sm">
                      {c.reps.map((r) => (
                        <li key={r.id}>
                          {r.name} <span className="text-muted-foreground">seit {fmtDate(r.since)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
                <Panel title="Ansprechpartner" bodyClassName="p-0">
                  <ul className="divide-y">
                    {c.contacts.map((u) => (
                      <li key={u.id} className="px-5 py-3 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">{u.name}</span>
                          <ToneBadge tone={u.isActive ? "primary" : "neutral"}>{COMPANY_ROLE[u.role] ?? u.role}</ToneBadge>
                        </div>
                        <p className="truncate text-muted-foreground">
                          {u.jobTitle && `${u.jobTitle} · `}
                          <a href={`mailto:${u.email}`} className="hover:underline">
                            {u.email}
                          </a>
                        </p>
                        {u.phone && (
                          <a href={`tel:${u.phone.replace(/\s/g, "")}`} className="text-muted-foreground hover:underline">
                            {u.phone}
                          </a>
                        )}
                        <p className="text-xs text-muted-foreground">{u.lastLoginAt ? `zuletzt angemeldet ${fmtDateTime(u.lastLoginAt)}` : "noch nie angemeldet"}</p>
                      </li>
                    ))}
                  </ul>
                </Panel>
                <Panel title="Adressen">
                  <ul className="space-y-3 text-sm">
                    {c.addresses.map((a) => (
                      <li key={a.id} className="flex gap-2">
                        <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                        <span>
                          <span className="font-medium">{a.label}</span> <span className="text-xs text-muted-foreground">({a.type === "billing" ? "Rechnung" : "Lieferung"})</span>
                          <br />
                          {a.street}, {a.postalCode} {a.city}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Panel>
                {c.openQuotes.length > 0 && (
                  <Panel title="Offene Angebote">
                    <ul className="space-y-2 text-sm">
                      {c.openQuotes.map((x) => (
                        <li key={x.id} className="flex items-center justify-between gap-2">
                          <Link href={`/${area === "intern" ? "intern" : "aussendienst"}/angebote/${x.id}`} className="text-primary tabular hover:underline">
                            {x.quoteNumber}
                          </Link>
                          <span className="tabular">{money(x.netCents)}</span>
                          <StatusBadge map={QUOTE_STATUS} value={x.status} />
                        </li>
                      ))}
                    </ul>
                  </Panel>
                )}
              </div>
            </div>
          </>
        );
      }}
    </QueryView>
  );
}


