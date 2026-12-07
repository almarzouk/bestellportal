"use client";

import { useQuery } from "@tanstack/react-query";
import { Copy, FileUp, KeyRound, RefreshCw, Send, Webhook } from "lucide-react";
import { Suspense, useRef, useState } from "react";
import { toast } from "sonner";
import { DataTable, Pagination } from "@/components/app/data-table";
import { ActionDialog, Field, selectClass, SubmitButton, toastError, useAction } from "@/components/app/form";
import { PageHeader, Panel, ToneBadge } from "@/components/app/page";
import { EmptyState, ForbiddenState, QueryView } from "@/components/app/states";
import { UrlTabs, useTab } from "@/components/app/url-tabs";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, type Paged } from "@/lib/api";
import { fmtDateTime, number, relative } from "@/lib/format";
import type { Tone } from "@/lib/labels";
import { hasRole, useSession } from "@/lib/session";

interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}
interface Endpoint {
  id: string;
  url: string;
  description: string | null;
  events: string[];
  isActive: boolean;
  createdAt: string;
  delivered: number;
  failed: number;
  pending: number;
}
interface Delivery {
  id: string;
  event: string;
  status: "pending" | "success" | "failed";
  attempts: number;
  lastStatusCode: number | null;
  lastError: string | null;
  deliveredAt: string | null;
  nextAttemptAt: string | null;
  createdAt: string;
}
interface ImportJob {
  id: string;
  kind: "products" | "prices" | "stock";
  status: string;
  fileName: string;
  source: string | null;
  totalRows: number;
  processedRows: number;
  errorRows: number;
  errors: { row: number; message: string }[] | null;
  createdAt: string;
  finishedAt: string | null;
}

const SCOPES: Record<string, string> = {
  "products:write": "Produkte schreiben",
  "prices:write": "Preise schreiben",
  "stock:write": "Bestände schreiben",
  "orders:read": "Bestellungen lesen",
  "orders:write": "Bestellungen bestätigen",
};
const EVENTS = ["order.created", "order.approved", "order.confirmed", "order.shipped", "order.cancelled", "quote.accepted", "return.approved", "invoice.created"];
const DELIVERY: Record<Delivery["status"], { label: string; tone: Tone }> = {
  success: { label: "zugestellt", tone: "success" },
  failed: { label: "fehlgeschlagen", tone: "danger" },
  pending: { label: "ausstehend", tone: "warning" },
};
const KIND: Record<ImportJob["kind"], string> = { products: "Produkte", prices: "Preise", stock: "Bestände" };

function SecretOnce({ title, value, onClose }: { title: string; value: string; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Wird nur jetzt angezeigt. Speichern Sie den Wert sicher, z. B. im Passwort-Manager des ERP-Teams.</DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Input readOnly value={value} className="font-mono text-xs" aria-label={title} onFocus={(e) => e.target.select()} />
          <Button
            variant="outline"
            size="icon"
            aria-label="Kopieren"
            onClick={async () => {
              await navigator.clipboard.writeText(value);
              toast.success("Kopiert");
            }}
          >
            <Copy />
          </Button>
        </div>
        <DialogFooter>
          <Button onClick={onClose}>Gespeichert, schließen</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ApiKeys() {
  const q = useQuery({ queryKey: ["api-keys"], queryFn: () => api<ApiKey[]>("/admin/api-keys") });
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>(["stock:write"]);
  const [secret, setSecret] = useState<string | null>(null);
  const create = useAction(() => api<{ id: string; key: string }>("/admin/api-keys", { method: "POST", body: { name: name.trim(), scopes } }), {
    invalidate: [["api-keys"]],
    onSuccess: (r) => {
      setOpen(false);
      setName("");
      setSecret(r.key);
    },
  });
  const revoke = useAction((id: string) => api(`/admin/api-keys/${id}/revoke`, { method: "POST" }), { success: "Schlüssel widerrufen.", invalidate: [["api-keys"]] });
  return (
    <Panel
      title="API-Schlüssel"
      description="Für das ERP: Bestände und Preise per PUT /api/v1/erp/…, Bestellungen abholen und bestätigen. Header: Authorization: Bearer bpk_…"
      bodyClassName="p-0"
      actions={
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm">
              <KeyRound /> Neuer Schlüssel
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>API-Schlüssel erzeugen</DialogTitle>
            </DialogHeader>
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim().length >= 2 && scopes.length) create.mutate();
              }}
            >
              <Field label="Bezeichnung" htmlFor="k-name" required>
                <Input id="k-name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. ERP Produktion" />
              </Field>
              <fieldset>
                <legend className="mb-2 text-sm font-medium">Berechtigungen</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {Object.entries(SCOPES).map(([s, l]) => (
                    <label key={s} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={scopes.includes(s)} onChange={(e) => setScopes(e.target.checked ? [...scopes, s] : scopes.filter((x) => x !== s))} />
                      {l}
                    </label>
                  ))}
                </div>
              </fieldset>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  Abbrechen
                </Button>
                <SubmitButton pending={create.isPending} disabled={name.trim().length < 2 || !scopes.length}>
                  Erzeugen
                </SubmitButton>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      }
    >
      {secret && <SecretOnce title="Neuer API-Schlüssel" value={secret} onClose={() => setSecret(null)} />}
      <QueryView query={q} empty={<p className="p-5 text-sm text-muted-foreground">Noch keine Schlüssel.</p>}>
        {(keys) => (
          <ul className="divide-y">
            {keys.map((k) => (
              <li key={k.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-medium">
                    {k.name} <span className="font-mono text-xs text-muted-foreground">{k.prefix}…</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {k.scopes.map((s) => SCOPES[s] ?? s).join(", ")} · {k.lastUsedAt ? `zuletzt genutzt ${relative(k.lastUsedAt)}` : "noch nie genutzt"}
                  </p>
                </div>
                {k.revokedAt ? (
                  <ToneBadge tone="neutral">widerrufen {fmtDateTime(k.revokedAt)}</ToneBadge>
                ) : (
                  <ActionDialog
                    trigger={
                      <Button variant="outline" size="sm" className="text-destructive">
                        Widerrufen
                      </Button>
                    }
                    title="Schlüssel widerrufen?"
                    description={`„${k.name}“ funktioniert danach sofort nicht mehr.`}
                    confirmLabel="Widerrufen"
                    destructive
                    onConfirm={() => revoke.mutateAsync(k.id)}
                    pending={revoke.isPending}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </QueryView>
    </Panel>
  );
}

function Deliveries({ endpoint }: { endpoint: Endpoint }) {
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ["deliveries", endpoint.id, page], queryFn: () => api<Paged<Delivery>>(`/admin/webhooks/${endpoint.id}/deliveries`, { query: { page, pageSize: 10 } }) });
  const retry = useAction((id: string) => api(`/admin/webhooks/deliveries/${id}/retry`, { method: "POST" }), { success: "Erneut eingeplant.", invalidate: [["deliveries", endpoint.id]] });
  return (
    <QueryView query={q} empty={<p className="px-5 pb-4 text-sm text-muted-foreground">Noch keine Zustellungen.</p>}>
      {(d) => (
        <div className="px-5 pb-4">
          <DataTable
            caption={`Zustellprotokoll ${endpoint.url}`}
            dense
            rows={d.items}
            rowKey={(x) => x.id}
            columns={[
              { key: "when", header: "Zeitpunkt", primary: true, cell: (x) => fmtDateTime(x.createdAt) },
              { key: "event", header: "Ereignis", cell: (x) => <span className="font-mono text-xs">{x.event}</span> },
              { key: "status", header: "Status", cell: (x) => <ToneBadge tone={DELIVERY[x.status].tone}>{DELIVERY[x.status].label}</ToneBadge> },
              { key: "att", header: "Versuche", align: "right", cell: (x) => x.attempts },
              { key: "code", header: "Antwort", cell: (x) => (x.lastStatusCode ? `HTTP ${x.lastStatusCode}` : x.lastError ?? "–") },
              {
                key: "act",
                header: <span className="sr-only">Aktion</span>,
                align: "right",
                cell: (x) =>
                  x.status === "failed" ? (
                    <Button variant="outline" size="sm" onClick={() => retry.mutate(x.id)} disabled={retry.isPending}>
                      <RefreshCw /> Erneut senden
                    </Button>
                  ) : null,
              },
            ]}
          />
          <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={setPage} />
        </div>
      )}
    </QueryView>
  );
}

function Webhooks() {
  const q = useQuery({ queryKey: ["webhooks"], queryFn: () => api<Endpoint[]>("/admin/webhooks") });
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ url: "", description: "", events: ["order.created"] as string[] });
  const [secret, setSecret] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const create = useAction(() => api<{ id: string; secret: string }>("/admin/webhooks", { method: "POST", body: { url: f.url.trim(), description: f.description.trim() || undefined, events: f.events } }), {
    invalidate: [["webhooks"]],
    onSuccess: (r) => {
      setOpen(false);
      setSecret(r.secret);
    },
  });
  const toggle = useAction((w: Endpoint) => api(`/admin/webhooks/${w.id}`, { method: "PATCH", body: { isActive: !w.isActive } }), { invalidate: [["webhooks"]] });
  const sync = useAction(() => api<{ queued: number }>("/erp/sync-now", { method: "POST" }), { success: (r) => `${r.queued} Bestellungen an das ERP übergeben.` });
  return (
    <div className="space-y-6">
      <Panel
        title="Webhooks"
        description="Ereignisse werden signiert (HMAC-SHA256, Header X-BestellPortal-Signature: t=…,v1=…) und bei Fehlern bis zu sechsmal mit wachsendem Abstand wiederholt."
        bodyClassName="p-0"
        actions={
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => sync.mutate()} disabled={sync.isPending}>
              <Send /> ERP jetzt synchronisieren
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <Button size="sm">
                  <Webhook /> Neuer Endpunkt
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Webhook-Endpunkt</DialogTitle>
                </DialogHeader>
                <form
                  className="space-y-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (/^https?:\/\//.test(f.url) && f.events.length) create.mutate();
                  }}
                >
                  <Field label="URL" htmlFor="w-url" required hint="In Produktion nur HTTPS">
                    <Input id="w-url" type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://erp.example.de/hooks/bestellportal" />
                  </Field>
                  <Field label="Beschreibung" htmlFor="w-desc">
                    <Input id="w-desc" maxLength={200} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
                  </Field>
                  <fieldset>
                    <legend className="mb-2 text-sm font-medium">Ereignisse</legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {EVENTS.map((ev) => (
                        <label key={ev} className="flex items-center gap-2 font-mono text-xs">
                          <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={f.events.includes(ev)} onChange={(e) => setF({ ...f, events: e.target.checked ? [...f.events, ev] : f.events.filter((x) => x !== ev) })} />
                          {ev}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                      Abbrechen
                    </Button>
                    <SubmitButton pending={create.isPending} disabled={!/^https?:\/\//.test(f.url) || !f.events.length}>
                      Anlegen
                    </SubmitButton>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        }
      >
        {secret && <SecretOnce title="Signaturgeheimnis" value={secret} onClose={() => setSecret(null)} />}
        <QueryView query={q} empty={<p className="p-5 text-sm text-muted-foreground">Keine Endpunkte.</p>}>
          {(list) => (
            <ul className="divide-y">
              {list.map((w) => (
                <li key={w.id}>
                  <div className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="truncate font-mono text-sm">{w.url}</p>
                      <p className="text-xs text-muted-foreground">
                        {w.description && `${w.description} · `}
                        {w.events.join(", ")}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <ToneBadge tone="success">{number(w.delivered)} zugestellt</ToneBadge>
                      {w.failed > 0 && <ToneBadge tone="danger">{number(w.failed)} fehlgeschlagen</ToneBadge>}
                      {w.pending > 0 && <ToneBadge tone="warning">{number(w.pending)} ausstehend</ToneBadge>}
                      <Button variant="ghost" size="sm" onClick={() => setShown(shown === w.id ? null : w.id)} aria-expanded={shown === w.id}>
                        Protokoll
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => toggle.mutate(w)}>
                        {w.isActive ? "Pausieren" : "Aktivieren"}
                      </Button>
                    </div>
                  </div>
                  {shown === w.id && <Deliveries endpoint={w} />}
                </li>
              ))}
            </ul>
          )}
        </QueryView>
      </Panel>
    </div>
  );
}

function Imports() {
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ["imports", page], queryFn: () => api<Paged<ImportJob>>("/admin/imports", { query: { page, pageSize: 10 } }), refetchInterval: (r) => (r.state.data?.items.some((i) => i.status === "running" || i.status === "queued") ? 2000 : false) });
  const [kind, setKind] = useState<ImportJob["kind"]>("stock");
  const [pending, setPending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <Panel title="CSV-Importe" description="Produkte, Preise oder Bestände in großen Mengen. Fehlerhafte Zeilen werden übersprungen und hier aufgelistet." bodyClassName="p-0">
      <div className="flex flex-wrap items-end gap-3 border-b px-5 py-4">
        <Field label="Art" htmlFor="imp-kind">
          <select id="imp-kind" className={selectClass} value={kind} onChange={(e) => setKind(e.target.value as ImportJob["kind"])}>
            {Object.entries(KIND).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (file.size > 2_000_000) return toast.error("Die Datei ist zu groß (max. 2 MB).");
            setPending(true);
            try {
              await api("/admin/imports", { method: "POST", body: { kind, fileName: file.name, csv: await file.text() } });
              toast.success("Import gestartet.");
              q.refetch();
            } catch (err) {
              toastError(err);
            } finally {
              setPending(false);
            }
          }}
        />
        <Button onClick={() => fileRef.current?.click()} disabled={pending}>
          <FileUp /> CSV hochladen
        </Button>
        <p className="text-xs text-muted-foreground">
          Bestände: <code>sku;onHand;restockDate</code> · Preise: <code>sku;priceCents</code>
        </p>
      </div>
      <QueryView query={q} empty={<EmptyState title="Noch keine Importe" />}>
        {(d) => (
          <div className="px-5 py-4">
            <ul className="space-y-3">
              {d.items.map((j) => (
                <li key={j.id} className="rounded-xl border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {KIND[j.kind]} · <span className="font-mono text-xs">{j.fileName}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      {j.source === "erp" && <ToneBadge tone="info">ERP</ToneBadge>}
                      <ToneBadge tone={j.status === "done" ? (j.errorRows ? "warning" : "success") : j.status === "failed" ? "danger" : "info"}>
                        {j.status === "done" ? "fertig" : j.status === "failed" ? "fehlgeschlagen" : "läuft"}
                      </ToneBadge>
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {fmtDateTime(j.createdAt)} · {number(j.processedRows)} von {number(j.totalRows)} Zeilen übernommen
                    {j.errorRows > 0 && `, ${j.errorRows} Fehler`}
                  </p>
                  {j.errors && j.errors.length > 0 && (
                    <ul className="mt-2 space-y-0.5 text-xs text-destructive">
                      {j.errors.slice(0, 5).map((e) => (
                        <li key={e.row}>
                          Zeile {e.row}: {e.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
            <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={setPage} />
          </div>
        )}
      </QueryView>
    </Panel>
  );
}

function Inner() {
  const tab = useTab(["webhooks", "schluessel", "importe"]);
  return (
    <>
      <UrlTabs
        current={tab}
        tabs={[
          { value: "webhooks", label: "Webhooks und ERP" },
          { value: "schluessel", label: "API-Schlüssel" },
          { value: "importe", label: "Importe" },
        ]}
      />
      {tab === "webhooks" && <Webhooks />}
      {tab === "schluessel" && <ApiKeys />}
      {tab === "importe" && <Imports />}
    </>
  );
}

export default function IntegrationPage() {
  const me = useSession();
  if (!hasRole(me, "admin")) return <ForbiddenState hint="Schnittstellen verwalten nur Admins." />;
  return (
    <>
      <PageHeader title="ERP und Schnittstellen" description="REST-API mit OpenAPI-Beschreibung unter /api/v1/openapi.json, signierte Webhooks und CSV-Importe." />
      <Suspense>
        <Inner />
      </Suspense>
    </>
  );
}
