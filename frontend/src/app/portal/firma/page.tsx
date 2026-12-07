"use client";

import { useQuery } from "@tanstack/react-query";
import { MapPin, Pencil, Plus, ShieldCheck, Trash2, UserPlus, Wallet } from "lucide-react";
import { Suspense, useState } from "react";
import { ActionDialog, Field, selectClass, SubmitButton, useAction } from "@/components/app/form";
import { KeyValues, PageHeader, Panel, ProgressBar, StatusBadge, ToneBadge } from "@/components/app/page";
import { EmptyState, ForbiddenState, QueryView } from "@/components/app/states";
import { UrlTabs, useTab } from "@/components/app/url-tabs";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { centsToInput, fmtDateTime, fmtMonth, money, parseEuro } from "@/lib/format";
import { COMPANY_ROLE, COMPANY_STATUS } from "@/lib/labels";
import { hasRole, useSession } from "@/lib/session";
import type { Address, CostCenter } from "@/lib/types";

interface CompanyUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  invitePending: boolean;
  role: "buyer" | "approver" | "admin";
  jobTitle: string | null;
  orderLimitCents: number | null;
  defaultCostCenterId: string | null;
}

interface Rule {
  id: string;
  name: string;
  costCenterId: string | null;
  minOrderCents: number | null;
  whenBudgetExceeded: boolean;
  approverUserId: string | null;
  isActive: boolean;
}

interface Company {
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
  paymentTerm: { label: string } | null;
  credit: { limitCents: number; usedCents: number } | null;
}

const TABS = ["benutzer", "adressen", "kostenstellen", "freigaben", "stammdaten"] as const;
const inv = (k: string) => [["company", k]];

/* ------------------------------------------------------------------ Benutzer */

function UserDialog({ user, costCenters, trigger }: { user?: CompanyUser; costCenters: CostCenter[]; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({
    email: user?.email ?? "",
    firstName: user?.firstName ?? "",
    lastName: user?.lastName ?? "",
    role: user?.role ?? "buyer",
    jobTitle: user?.jobTitle ?? "",
    limit: centsToInput(user?.orderLimitCents),
    costCenter: user?.defaultCostCenterId ?? "",
  });
  const save = useAction(
    () => {
      const common = { role: f.role, jobTitle: f.jobTitle.trim() || null, orderLimitCents: f.limit ? parseEuro(f.limit) : null, defaultCostCenterId: f.costCenter || null };
      return user
        ? api(`/company/users/${user.id}`, { method: "PATCH", body: common })
        : api("/company/users", { method: "POST", body: { ...common, jobTitle: common.jobTitle ?? undefined, email: f.email.trim(), firstName: f.firstName.trim(), lastName: f.lastName.trim() } });
    },
    { success: user ? "Benutzer gespeichert." : "Einladung verschickt (7 Tage gültig).", invalidate: inv("users"), onSuccess: () => setOpen(false) },
  );
  const valid = user || (/^\S+@\S+\.\S+$/.test(f.email) && f.firstName.trim() && f.lastName.trim());
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{user ? `${user.firstName} ${user.lastName}` : "Benutzer einladen"}</DialogTitle>
          <DialogDescription>{user ? user.email : "Die Person erhält eine E-Mail mit einem Link zum Festlegen des Passworts."}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) save.mutate();
          }}
        >
          {!user && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Vorname" htmlFor="u-fn" required>
                  <Input id="u-fn" value={f.firstName} onChange={(e) => setF({ ...f, firstName: e.target.value })} />
                </Field>
                <Field label="Nachname" htmlFor="u-ln" required>
                  <Input id="u-ln" value={f.lastName} onChange={(e) => setF({ ...f, lastName: e.target.value })} />
                </Field>
              </div>
              <Field label="E-Mail-Adresse" htmlFor="u-mail" required>
                <Input id="u-mail" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
              </Field>
            </>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Rolle" htmlFor="u-role" required>
              <select id="u-role" className={selectClass} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as CompanyUser["role"] })}>
                {Object.entries(COMPANY_ROLE).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Funktion" htmlFor="u-job">
              <Input id="u-job" value={f.jobTitle} maxLength={80} onChange={(e) => setF({ ...f, jobTitle: e.target.value })} placeholder="z. B. Küchenchef" />
            </Field>
            <Field label="Bestelllimit (€)" htmlFor="u-limit" hint="Darüber ist eine Freigabe nötig. Leer = kein Limit.">
              <Input id="u-limit" inputMode="decimal" value={f.limit} onChange={(e) => setF({ ...f, limit: e.target.value })} />
            </Field>
            <Field label="Standard-Kostenstelle" htmlFor="u-cc">
              <select id="u-cc" className={selectClass} value={f.costCenter} onChange={(e) => setF({ ...f, costCenter: e.target.value })}>
                <option value="">keine</option>
                {costCenters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {c.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Abbrechen
            </Button>
            <SubmitButton pending={save.isPending} disabled={!valid}>
              {user ? "Speichern" : "Einladen"}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function UsersTab({ costCenters }: { costCenters: CostCenter[] }) {
  const me = useSession();
  const q = useQuery({ queryKey: ["company", "users"], queryFn: () => api<CompanyUser[]>("/company/users") });
  const toggle = useAction((u: CompanyUser) => api(`/company/users/${u.id}`, { method: "PATCH", body: { isActive: !u.isActive } }), { success: "Status geändert.", invalidate: inv("users") });
  return (
    <Panel
      title="Benutzer"
      description="Wer darf bestellen, freigeben und verwalten?"
      actions={
        <UserDialog
          costCenters={costCenters}
          trigger={
            <Button size="sm">
              <UserPlus /> Einladen
            </Button>
          }
        />
      }
      bodyClassName="p-0"
    >
      <QueryView query={q}>
        {(users) => (
          <ul className="divide-y">
            {users.map((u) => (
              <li key={u.id} className="flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-medium">
                    {u.firstName} {u.lastName}
                    {u.id === me.userId && <span className="ml-1 text-xs text-muted-foreground">(Sie)</span>}
                  </p>
                  <p className="truncate text-sm text-muted-foreground">
                    {u.email}
                    {u.jobTitle && ` · ${u.jobTitle}`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <ToneBadge tone="primary">{COMPANY_ROLE[u.role]}</ToneBadge>
                  {u.orderLimitCents != null && <ToneBadge tone="neutral">Limit {money(u.orderLimitCents)}</ToneBadge>}
                  {u.invitePending ? <ToneBadge tone="warning">Einladung offen</ToneBadge> : !u.isActive ? <ToneBadge tone="danger">Deaktiviert</ToneBadge> : null}
                  <span className="hidden text-xs text-muted-foreground lg:inline">{u.lastLoginAt ? `zuletzt ${fmtDateTime(u.lastLoginAt)}` : "noch nie angemeldet"}</span>
                  <UserDialog
                    user={u}
                    costCenters={costCenters}
                    trigger={
                      <Button variant="ghost" size="icon" aria-label={`${u.firstName} ${u.lastName} bearbeiten`}>
                        <Pencil />
                      </Button>
                    }
                  />
                  {u.id !== me.userId && (
                    <Button variant="outline" size="sm" onClick={() => toggle.mutate(u)} disabled={toggle.isPending}>
                      {u.isActive ? "Deaktivieren" : "Aktivieren"}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </QueryView>
    </Panel>
  );
}

/* ------------------------------------------------------------------ Adressen */

function AddressDialog({ address, trigger }: { address?: Address; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({
    type: address?.type ?? "shipping",
    label: address?.label ?? "",
    recipient: address?.recipient ?? "",
    street: address?.street ?? "",
    postalCode: address?.postalCode ?? "",
    city: address?.city ?? "",
    isDefault: address?.isDefault ?? false,
    deliveryNotes: address?.deliveryNotes ?? "",
  });
  const save = useAction(
    () => {
      const body = { ...f, deliveryNotes: f.deliveryNotes.trim() || null };
      return address ? api(`/company/addresses/${address.id}`, { method: "PATCH", body }) : api("/company/addresses", { method: "POST", body: { ...body, country: "DE" } });
    },
    { success: "Adresse gespeichert.", invalidate: inv("addresses"), onSuccess: () => setOpen(false) },
  );
  const valid = f.label.trim() && f.recipient.trim() && f.street.trim().length >= 3 && /^\d{5}$/.test(f.postalCode) && f.city.trim().length >= 2;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{address ? "Adresse bearbeiten" : "Neue Adresse"}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) save.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Art" htmlFor="a-type" required>
              <select id="a-type" className={selectClass} value={f.type} disabled={!!address} onChange={(e) => setF({ ...f, type: e.target.value as Address["type"] })}>
                <option value="shipping">Lieferadresse</option>
                <option value="billing">Rechnungsadresse</option>
              </select>
            </Field>
            <Field label="Bezeichnung" htmlFor="a-label" required>
              <Input id="a-label" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="z. B. Hauptküche" />
            </Field>
          </div>
          <Field label="Empfänger" htmlFor="a-rec" required>
            <Input id="a-rec" value={f.recipient} onChange={(e) => setF({ ...f, recipient: e.target.value })} />
          </Field>
          <Field label="Straße und Hausnummer" htmlFor="a-street" required>
            <Input id="a-street" autoComplete="street-address" value={f.street} onChange={(e) => setF({ ...f, street: e.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
            <Field label="PLZ" htmlFor="a-plz" required error={f.postalCode && !/^\d{5}$/.test(f.postalCode) ? "5 Ziffern" : undefined}>
              <Input id="a-plz" inputMode="numeric" autoComplete="postal-code" maxLength={5} value={f.postalCode} onChange={(e) => setF({ ...f, postalCode: e.target.value })} />
            </Field>
            <Field label="Ort" htmlFor="a-city" required>
              <Input id="a-city" autoComplete="address-level2" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} />
            </Field>
          </div>
          {f.type === "shipping" && (
            <Field label="Lieferhinweis" htmlFor="a-notes">
              <Input id="a-notes" maxLength={300} value={f.deliveryNotes} onChange={(e) => setF({ ...f, deliveryNotes: e.target.value })} placeholder="z. B. Anlieferung über Hof, Mo–Fr 7–11 Uhr" />
            </Field>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={f.isDefault} onChange={(e) => setF({ ...f, isDefault: e.target.checked })} />
            Als Standard verwenden
          </label>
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

function AddressesTab() {
  const q = useQuery({ queryKey: ["company", "addresses"], queryFn: () => api<Address[]>("/company/addresses") });
  const del = useAction((id: string) => api(`/company/addresses/${id}`, { method: "DELETE" }), { success: "Adresse gelöscht.", invalidate: inv("addresses") });
  return (
    <QueryView query={q} empty={<EmptyState icon={MapPin} title="Keine Adressen" />}>
      {(list) => (
        <div className="space-y-6">
          <div className="flex justify-end">
            <AddressDialog
              trigger={
                <Button size="sm">
                  <Plus /> Adresse hinzufügen
                </Button>
              }
            />
          </div>
          {(["shipping", "billing"] as const).map((type) => (
            <section key={type} aria-labelledby={`h-${type}`}>
              <h2 id={`h-${type}`} className="mb-3 font-semibold">
                {type === "shipping" ? "Lieferadressen" : "Rechnungsadressen"}
              </h2>
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {list
                  .filter((a) => a.type === type)
                  .map((a) => (
                    <li key={a.id} className="flex flex-col rounded-2xl border bg-card p-4 shadow-[var(--shadow-card)]">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="font-medium">{a.label}</span>
                        {a.isDefault && <ToneBadge tone="primary">Standard</ToneBadge>}
                      </div>
                      <address className="text-sm text-muted-foreground not-italic">
                        {a.recipient}
                        <br />
                        {a.street}
                        <br />
                        {a.postalCode} {a.city}
                      </address>
                      {a.deliveryNotes && <p className="mt-2 text-xs text-muted-foreground">{a.deliveryNotes}</p>}
                      <div className="mt-auto flex gap-1 pt-3">
                        <AddressDialog
                          address={a}
                          trigger={
                            <Button variant="ghost" size="sm">
                              <Pencil /> Bearbeiten
                            </Button>
                          }
                        />
                        {!a.isDefault && (
                          <ActionDialog
                            trigger={
                              <Button variant="ghost" size="sm" className="text-destructive">
                                <Trash2 /> Löschen
                              </Button>
                            }
                            title="Adresse löschen?"
                            description={`${a.label}, ${a.street}, ${a.city}. Bestehende Bestellungen behalten ihre Adresse.`}
                            confirmLabel="Löschen"
                            destructive
                            onConfirm={() => del.mutateAsync(a.id)}
                            pending={del.isPending}
                          />
                        )}
                      </div>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </QueryView>
  );
}

/* ------------------------------------------------------------------ Kostenstellen */

function BudgetDialog({ cc }: { cc: CostCenter }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(centsToInput(cc.budgetCents ?? null));
  const month = (cc.month ?? new Date().toISOString()).slice(0, 7);
  const save = useAction(() => api("/company/budgets", { method: "PUT", body: { costCenterId: cc.id, month, amountCents: parseEuro(amount) ?? 0 } }), {
    success: "Budget gespeichert.",
    invalidate: inv("cost-centers"),
    onSuccess: () => setOpen(false),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Wallet /> Budget
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            Monatsbudget {cc.code} · {cc.name}
          </DialogTitle>
          <DialogDescription>Für {fmtMonth(month + "-01")}. Bestellungen über dem Budget gehen in die Freigabe, wenn eine passende Regel aktiv ist.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (parseEuro(amount) !== null) save.mutate();
          }}
        >
          <Field label="Budget netto (€)" htmlFor="budget" required>
            <Input id="budget" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Abbrechen
            </Button>
            <SubmitButton pending={save.isPending} disabled={parseEuro(amount) === null}>
              Speichern
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CostCentersTab({ costCenters }: { costCenters: CostCenter[] }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const add = useAction(() => api("/company/cost-centers", { method: "POST", body: { code: code.trim(), name: name.trim() } }), {
    success: "Kostenstelle angelegt.",
    invalidate: inv("cost-centers"),
    onSuccess: () => {
      setCode("");
      setName("");
    },
  });
  const toggle = useAction((c: CostCenter) => api(`/company/cost-centers/${c.id}`, { method: "PATCH", body: { isActive: !c.isActive } }), { invalidate: inv("cost-centers") });
  return (
    <div className="space-y-6">
      <Panel title="Kostenstellen und Budgets" description={`Verbrauch im ${fmtMonth(new Date().toISOString())} aus Bestellungen netto.`} bodyClassName="p-0">
        {costCenters.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">Noch keine Kostenstellen.</p>
        ) : (
          <ul className="divide-y">
            {costCenters.map((c) => {
              const budget = c.budgetCents ?? 0;
              const spent = c.spentCents ?? 0;
              const ratio = budget > 0 ? spent / budget : 0;
              return (
                <li key={c.id} className="grid gap-3 px-5 py-4 md:grid-cols-[1fr_minmax(200px,320px)_auto] md:items-center">
                  <div>
                    <p className="font-medium">
                      <span className="tabular text-muted-foreground">{c.code}</span> · {c.name}
                    </p>
                    {!c.isActive && <ToneBadge tone="neutral">inaktiv</ToneBadge>}
                  </div>
                  {budget > 0 ? (
                    <ProgressBar value={Math.min(1, ratio)} tone={ratio > 1 ? "danger" : ratio > 0.8 ? "warning" : "primary"} label={`${money(spent)} von ${money(budget)}`} />
                  ) : (
                    <span className="text-sm text-muted-foreground">kein Budget · {money(spent)} verbraucht</span>
                  )}
                  <div className="flex gap-2">
                    <BudgetDialog cc={c} />
                    <Button variant="ghost" size="sm" onClick={() => toggle.mutate(c)}>
                      {c.isActive ? "Deaktivieren" : "Aktivieren"}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
      <Panel title="Neue Kostenstelle">
        <form
          className="grid gap-3 sm:grid-cols-[140px_1fr_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim() && name.trim()) add.mutate();
          }}
        >
          <Field label="Nummer" htmlFor="cc-code" required>
            <Input id="cc-code" maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} placeholder="150" />
          </Field>
          <Field label="Bezeichnung" htmlFor="cc-name" required>
            <Input id="cc-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Frühstück" />
          </Field>
          <SubmitButton pending={add.isPending} disabled={!code.trim() || !name.trim()}>
            <Plus /> Anlegen
          </SubmitButton>
        </form>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ Freigaberegeln */

function RulesTab({ costCenters }: { costCenters: CostCenter[] }) {
  const rules = useQuery({ queryKey: ["company", "rules"], queryFn: () => api<Rule[]>("/company/approval-rules") });
  const users = useQuery({ queryKey: ["company", "users"], queryFn: () => api<CompanyUser[]>("/company/users") });
  const approvers = (users.data ?? []).filter((u) => u.role !== "buyer" && u.isActive);
  const [f, setF] = useState({ name: "", min: "", costCenterId: "", budget: false, approver: "" });
  const add = useAction(
    () =>
      api("/company/approval-rules", {
        method: "POST",
        body: { name: f.name.trim(), minOrderCents: f.min ? parseEuro(f.min) : null, costCenterId: f.costCenterId || null, whenBudgetExceeded: f.budget, approverUserId: f.approver || null },
      }),
    { success: "Regel angelegt.", invalidate: inv("rules"), onSuccess: () => setF({ name: "", min: "", costCenterId: "", budget: false, approver: "" }) },
  );
  const toggle = useAction((r: Rule) => api(`/company/approval-rules/${r.id}`, { method: "PATCH", body: { isActive: !r.isActive } }), { invalidate: inv("rules") });
  const del = useAction((id: string) => api(`/company/approval-rules/${id}`, { method: "DELETE" }), { success: "Regel gelöscht.", invalidate: inv("rules") });
  const cc = (id: string | null) => costCenters.find((c) => c.id === id);
  const who = (id: string | null) => users.data?.find((u) => u.id === id);
  return (
    <div className="space-y-6">
      <Panel title="Freigaberegeln" description="Greift eine Regel, wartet die Bestellung auf eine Freigabe. Eigene Bestellungen kann niemand selbst freigeben." bodyClassName="p-0">
        <QueryView query={rules} empty={<p className="p-5 text-sm text-muted-foreground">Keine Regeln – alle Bestellungen innerhalb der persönlichen Limits gehen direkt raus.</p>}>
          {(list) => (
            <ul className="divide-y">
              {list.map((r) => (
                <li key={r.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-medium">{r.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {[
                        r.minOrderCents != null && `ab ${money(r.minOrderCents)}`,
                        r.whenBudgetExceeded && "wenn Budget überschritten",
                        cc(r.costCenterId) && `Kostenstelle ${cc(r.costCenterId)!.code}`,
                        `Freigabe durch ${who(r.approverUserId) ? `${who(r.approverUserId)!.firstName} ${who(r.approverUserId)!.lastName}` : "alle Freigeber"}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <ToneBadge tone={r.isActive ? "success" : "neutral"}>{r.isActive ? "aktiv" : "pausiert"}</ToneBadge>
                    <Button variant="outline" size="sm" onClick={() => toggle.mutate(r)}>
                      {r.isActive ? "Pausieren" : "Aktivieren"}
                    </Button>
                    <ActionDialog
                      trigger={
                        <Button variant="ghost" size="icon" aria-label={`Regel ${r.name} löschen`}>
                          <Trash2 />
                        </Button>
                      }
                      title="Regel löschen?"
                      description={r.name}
                      confirmLabel="Löschen"
                      destructive
                      onConfirm={() => del.mutateAsync(r.id)}
                      pending={del.isPending}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </QueryView>
      </Panel>
      <Panel title="Neue Regel">
        <form
          className="grid gap-4 md:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (f.name.trim() && (f.min || f.budget)) add.mutate();
          }}
        >
          <Field label="Name" htmlFor="r-name" required>
            <Input id="r-name" maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="z. B. Bestellungen ab 1.000 €" />
          </Field>
          <Field label="Ab Bestellwert netto (€)" htmlFor="r-min">
            <Input id="r-min" inputMode="decimal" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} />
          </Field>
          <Field label="Nur für Kostenstelle" htmlFor="r-cc">
            <select id="r-cc" className={selectClass} value={f.costCenterId} onChange={(e) => setF({ ...f, costCenterId: e.target.value })}>
              <option value="">alle</option>
              {costCenters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Freigabe durch" htmlFor="r-who">
            <select id="r-who" className={selectClass} value={f.approver} onChange={(e) => setF({ ...f, approver: e.target.value })}>
              <option value="">alle Freigeber</option>
              {approvers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.firstName} {u.lastName}
                </option>
              ))}
            </select>
          </Field>
          <label className="flex items-center gap-2 text-sm md:col-span-2">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={f.budget} onChange={(e) => setF({ ...f, budget: e.target.checked })} />
            Auch auslösen, wenn das Monatsbudget der Kostenstelle überschritten wird
          </label>
          <div className="md:col-span-2">
            <SubmitButton pending={add.isPending} disabled={!f.name.trim() || (!f.min && !f.budget)}>
              <ShieldCheck /> Regel anlegen
            </SubmitButton>
          </div>
        </form>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ Stammdaten */

function MasterDataTab() {
  const q = useQuery({ queryKey: ["company"], queryFn: () => api<Company>("/company") });
  const [f, setF] = useState<{ email: string; phone: string } | null>(null);
  const save = useAction(() => api("/company", { method: "PATCH", body: { email: f!.email.trim(), phone: f!.phone.trim() || null } }), {
    success: "Kontaktdaten gespeichert.",
    invalidate: [["company"]],
  });
  return (
    <QueryView query={q}>
      {(c) => {
        const v = f ?? { email: c.email, phone: c.phone ?? "" };
        return (
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="Unternehmen" actions={<StatusBadge map={COMPANY_STATUS} value={c.status} />}>
              <KeyValues
                items={[
                  ["Firma", `${c.name}`],
                  ["Kundennummer", c.customerNumber],
                  ["USt-IdNr.", c.vatId ?? "–"],
                  ["Handelsregister", c.commercialRegister ?? "–"],
                  ["Branche", c.industry ?? "–"],
                  ["Zahlungsbedingung", c.paymentTerm?.label ?? "–"],
                  ["Kreditrahmen", money(c.credit?.limitCents ?? 0)],
                ]}
              />
              <p className="mt-4 text-xs text-muted-foreground">Firmendaten, Zahlungsbedingung und Kreditrahmen ändert der Innendienst. Schreiben Sie uns bei Änderungen.</p>
            </Panel>
            <Panel title="Kontakt für Bestellungen und Rechnungen">
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  save.mutate();
                }}
              >
                <Field label="E-Mail" htmlFor="c-mail" required>
                  <Input id="c-mail" type="email" value={v.email} onChange={(e) => setF({ ...v, email: e.target.value })} />
                </Field>
                <Field label="Telefon" htmlFor="c-phone">
                  <Input id="c-phone" type="tel" value={v.phone} onChange={(e) => setF({ ...v, phone: e.target.value })} />
                </Field>
                <SubmitButton pending={save.isPending} disabled={!/^\S+@\S+\.\S+$/.test(v.email)}>
                  Speichern
                </SubmitButton>
              </form>
            </Panel>
          </div>
        );
      }}
    </QueryView>
  );
}

function Inner() {
  const tab = useTab(TABS);
  const costCenters = useQuery({ queryKey: ["company", "cost-centers"], queryFn: () => api<CostCenter[]>("/company/cost-centers") });
  const cc = costCenters.data ?? [];
  return (
    <>
      <UrlTabs
        current={tab}
        tabs={[
          { value: "benutzer", label: "Benutzer" },
          { value: "adressen", label: "Adressen" },
          { value: "kostenstellen", label: "Kostenstellen" },
          { value: "freigaben", label: "Freigaberegeln" },
          { value: "stammdaten", label: "Stammdaten" },
        ]}
      />
      {tab === "benutzer" && <UsersTab costCenters={cc} />}
      {tab === "adressen" && <AddressesTab />}
      {tab === "kostenstellen" && <CostCentersTab costCenters={cc} />}
      {tab === "freigaben" && <RulesTab costCenters={cc} />}
      {tab === "stammdaten" && <MasterDataTab />}
    </>
  );
}

export default function CompanyPage() {
  const me = useSession();
  if (!hasRole(me, "customer_admin")) return <ForbiddenState hint="Die Firmenverwaltung ist Kundenadmins vorbehalten." />;
  return (
    <>
      <PageHeader title="Firma verwalten" description="Benutzer, Adressen, Kostenstellen mit Budgets und Freigaberegeln." />
      <Suspense>
        <Inner />
      </Suspense>
    </>
  );
}
