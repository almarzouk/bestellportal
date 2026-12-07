"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileSignature, FileText, MessageSquareQuote, Plus, Trash2, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { DataTable, FilterSelect, Pagination, SearchBox, Toolbar, useListParams } from "@/components/app/data-table";
import { ActionDialog, errorMessage, Field, selectClass, SubmitButton, useAction } from "@/components/app/form";
import { KeyValues, Money, PageHeader, Panel, StatusBadge, ToneBadge } from "@/components/app/page";
import { EmptyState, QueryView } from "@/components/app/states";
import { VariantSearch } from "@/components/shop/variant-search";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, fileUrl, newIdempotencyKey, type Paged } from "@/lib/api";
import { addDaysIso, centsToInput, fmtDate, fmtDateTime, money, number, parseEuro, percent } from "@/lib/format";
import { QUOTE_REQUEST_STATUS, QUOTE_STATUS } from "@/lib/labels";
import type { Address, CostCenter } from "@/lib/types";
type Area = "portal" | "intern" | "aussendienst";

interface QuoteRequestListItem {
  id: string;
  requestNumber: string;
  status: string;
  message: string | null;
  createdAt: string;
  companyId: string;
  companyName: string;
  requestedBy: string;
  itemCount: number;
}

interface QuoteListItem {
  id: string;
  quoteNumber: string;
  status: string;
  validUntil: string;
  netCents: number;
  createdAt: string;
  orderId: string | null;
  companyId: string;
  companyName: string;
  createdBy: string;
}

interface QuoteRequestDetail {
  id: string;
  requestNumber: string;
  companyId: string;
  message: string | null;
  status: string;
  createdAt: string;
  company: { name: string; customerNumber: string };
  quotes: { id: string; quoteNumber: string; status: string; validUntil: string; netCents: number }[];
  items: { id: string; variantId: string; quantity: number; targetPriceCents: number | null; sku: string; name: string; currentUnitPriceCents: number | null }[];
}

interface QuoteDetail {
  id: string;
  quoteNumber: string;
  quoteRequestId: string | null;
  companyId: string;
  status: string;
  validUntil: string;
  note: string | null;
  netCents: number;
  acceptedAt: string | null;
  orderId: string | null;
  createdAt: string;
  company: { name: string; customerNumber: string };
  items: { id: string; variantId: string; quantity: number; unitPriceCents: number; sku: string; name: string; vatRate: number }[];
}

/* ------------------------------------------------------------------ Listen */

export function QuoteRequestList({ area }: { area: Area }) {
  const params = useListParams();
  const query = { page: params.page, pageSize: 20, q: params.get("q"), status: params.get("status") };
  const q = useQuery({ queryKey: ["quote-requests", query], queryFn: () => api<Paged<QuoteRequestListItem>>("/quote-requests", { query }), placeholderData: (p) => p });
  return (
    <>
      <Toolbar>
        <SearchBox value={params.get("q")} onChange={(v) => params.set({ q: v })} placeholder={area !== "portal" ? "Anfragenummer oder Kunde" : "Anfragenummer"} />
        <FilterSelect label="Status" value={params.get("status")} onChange={(status) => params.set({ status })} options={Object.entries(QUOTE_REQUEST_STATUS).map(([value, s]) => ({ value, label: s.label }))} />
      </Toolbar>
      <QueryView query={q} empty={<EmptyState icon={MessageSquareQuote} title="Keine Anfragen" hint="Für Großmengen und Sonderkonditionen fragen Sie ein individuelles Angebot an." />}>
        {(d) => (
          <>
            <DataTable
              caption="Angebotsanfragen"
              rows={d.items}
              rowKey={(r) => r.id}
              href={(r) => `/${area}/angebote/anfragen/${r.id}`}
              columns={[
                { key: "nr", header: "Anfrage", primary: true, cell: (r) => <span className="tabular">{r.requestNumber}</span> },
                ...(area !== "portal" ? [{ key: "co", header: "Kunde", cell: (r: QuoteRequestListItem) => <span className="block max-w-56 truncate">{r.companyName}</span> }] : []),
                { key: "date", header: "Datum", cell: (r) => fmtDate(r.createdAt) },
                { key: "by", header: "Angefragt von", hideOnMobile: true, cell: (r) => r.requestedBy },
                { key: "msg", header: "Nachricht", hideOnMobile: true, className: area !== "portal" ? "hidden 2xl:table-cell" : undefined, cell: (r) => <span className="block max-w-72 truncate text-muted-foreground">{r.message ?? "–"}</span> },
                { key: "pos", header: "Pos.", align: "right", cell: (r) => r.itemCount },
                { key: "status", header: "Status", cell: (r) => <StatusBadge map={QUOTE_REQUEST_STATUS} value={r.status} /> },
              ]}
            />
            <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={(page) => params.set({ page }, false)} />
          </>
        )}
      </QueryView>
    </>
  );
}

export function QuoteList({ area }: { area: Area }) {
  const params = useListParams();
  const query = { page: params.page, pageSize: 20, q: params.get("q"), status: params.get("qstatus") };
  const q = useQuery({ queryKey: ["quotes", query], queryFn: () => api<Paged<QuoteListItem>>("/quotes", { query }), placeholderData: (p) => p });
  return (
    <>
      <Toolbar>
        <FilterSelect label="Status" value={params.get("qstatus")} onChange={(qstatus) => params.set({ qstatus })} options={Object.entries(QUOTE_STATUS).map(([value, s]) => ({ value, label: s.label }))} />
      </Toolbar>
      <QueryView query={q} empty={<EmptyState icon={FileSignature} title="Keine Angebote" hint="Angebote zu Ihren Anfragen erscheinen hier." />}>
        {(d) => (
          <>
            <DataTable
              caption="Angebote"
              rows={d.items}
              rowKey={(r) => r.id}
              href={(r) => `/${area}/angebote/${r.id}`}
              columns={[
                { key: "nr", header: "Angebot", primary: true, cell: (r) => <span className="tabular">{r.quoteNumber}</span> },
                ...(area !== "portal" ? [{ key: "co", header: "Kunde", cell: (r: QuoteListItem) => <span className="block max-w-56 truncate">{r.companyName}</span> }] : []),
                { key: "date", header: "Erstellt", cell: (r) => fmtDate(r.createdAt) },
                { key: "valid", header: "Gültig bis", cell: (r) => fmtDate(r.validUntil) },
                { key: "by", header: "Ansprechpartner", hideOnMobile: true, cell: (r) => r.createdBy },
                { key: "status", header: "Status", cell: (r) => <StatusBadge map={QUOTE_STATUS} value={r.status} /> },
                { key: "net", header: "Netto", align: "right", cell: (r) => <Money cents={r.netCents} strong /> },
              ]}
            />
            <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={(page) => params.set({ page }, false)} />
          </>
        )}
      </QueryView>
    </>
  );
}

/* ------------------------------------------------------------------ Anfrage stellen (Kunde) */

interface Row {
  variantId: string;
  sku: string;
  name: string;
  quantity: string;
  target: string;
  currentCents: number | null;
}

export function QuoteRequestForm() {
  const router = useRouter();
  const qc = useQueryClient();
  const [rows, setRows] = useState<Row[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const valid = rows.length > 0 && rows.every((r) => Number(r.quantity) > 0 && (!r.target || parseEuro(r.target) !== null));

  return (
    <form
      className="grid gap-6 lg:grid-cols-[1fr_340px]"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid) return;
        setError(null);
        setPending(true);
        try {
          const r = await api<{ id: string }>("/quote-requests", {
            method: "POST",
            body: {
              message: message.trim() || undefined,
              items: rows.map((r) => ({ variantId: r.variantId, quantity: Math.floor(Number(r.quantity)), targetPriceCents: r.target ? parseEuro(r.target) : null })),
            },
          });
          await qc.invalidateQueries({ queryKey: ["quote-requests"] });
          router.push(`/portal/angebote/anfragen/${r.id}`);
        } catch (err) {
          setError(errorMessage(err));
          setPending(false);
        }
      }}
    >
      <Panel title="Artikel und Mengen" description="Nennen Sie die gewünschte Menge und optional Ihren Zielpreis je Einheit.">
        <VariantSearch
          placeholder="Artikel suchen und zur Anfrage hinzufügen"
          onSelect={(v) =>
            setRows((list) =>
              list.some((r) => r.variantId === v.id)
                ? list
                : [...list, { variantId: v.id, sku: v.sku, name: `${v.productName} – ${v.name}`, quantity: String(Math.max(v.minOrderQuantity ?? 1, (v.quantityPerUnit ?? 1) * 10)), target: "", currentCents: v.unitPriceCents }],
            )
          }
        />
        {rows.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Noch keine Artikel. Suchen Sie oben nach Name oder Artikelnummer.</p>
        ) : (
          <ul className="mt-4 divide-y">
            {rows.map((r, i) => (
              <li key={r.variantId} className="grid gap-3 py-3 sm:grid-cols-[1fr_110px_130px_40px] sm:items-end">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{r.name}</p>
                  <p className="text-xs text-muted-foreground tabular">
                    {r.sku} · Ihr Preis {money(r.currentCents)}
                  </p>
                </div>
                <Field label="Menge" htmlFor={`q-${i}`}>
                  <Input id={`q-${i}`} type="number" min={1} value={r.quantity} onChange={(e) => setRows((l) => l.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} />
                </Field>
                <Field label="Zielpreis (€)" htmlFor={`t-${i}`}>
                  <Input id={`t-${i}`} inputMode="decimal" placeholder="optional" value={r.target} onChange={(e) => setRows((l) => l.map((x, j) => (j === i ? { ...x, target: e.target.value } : x)))} />
                </Field>
                <Button type="button" variant="ghost" size="icon" aria-label={`${r.name} entfernen`} onClick={() => setRows((l) => l.filter((_, j) => j !== i))}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <div className="space-y-4">
        <Panel title="Nachricht an den Innendienst">
          <Field label="Anlass, Liefertermin, Besonderheiten" htmlFor="msg">
            <Textarea id="msg" rows={5} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="z. B. Sommerfest mit 400 Gästen, Lieferung bis 15. Juni" />
          </Field>
          {error && (
            <p role="alert" className="mt-3 rounded-xl bg-destructive-soft px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          <SubmitButton pending={pending} disabled={!valid} className="mt-4 w-full">
            Angebot anfragen
          </SubmitButton>
          <p className="mt-2 text-xs text-muted-foreground">Wir antworten in der Regel innerhalb eines Werktags.</p>
        </Panel>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ Anfrage-Detail */

export function QuoteRequestDetailView({ id, area }: { id: string; area: Area }) {
  const q = useQuery({ queryKey: ["quote-request", id], queryFn: () => api<QuoteRequestDetail>(`/quote-requests/${id}`) });
  return (
    <QueryView query={q}>
      {(r) => (
        <>
          <PageHeader
            back={{ href: `/${area}/angebote`, label: "Angebote und Anfragen" }}
            title={`Anfrage ${r.requestNumber}`}
            meta={
              <>
                <StatusBadge map={QUOTE_REQUEST_STATUS} value={r.status} />
                <span className="text-sm text-muted-foreground">
                  vom {fmtDateTime(r.createdAt)}
                  {area !== "portal" && ` · ${r.company.name} (${r.company.customerNumber})`}
                </span>
              </>
            }
          />
          <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
            <div className="space-y-6">
              <Panel title="Angefragte Artikel" bodyClassName="p-0">
                <ul className="divide-y">
                  {r.items.map((it) => (
                    <li key={it.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="font-medium">{it.name}</p>
                        <p className="text-xs text-muted-foreground tabular">{it.sku}</p>
                      </div>
                      <div className="flex gap-6 text-sm tabular sm:text-right">
                        <span>
                          <span className="block text-xs text-muted-foreground">Menge</span>
                          {number(it.quantity)}
                        </span>
                        <span>
                          <span className="block text-xs text-muted-foreground">Zielpreis</span>
                          {money(it.targetPriceCents)}
                        </span>
                        <span>
                          <span className="block text-xs text-muted-foreground">Aktueller Preis</span>
                          {money(it.currentUnitPriceCents)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </Panel>
              {area !== "portal" && r.status === "open" && <CreateQuoteForm request={r} base={`/${area}`} />}
            </div>
            <div className="space-y-6">
              {r.message && (
                <Panel title="Nachricht">
                  <p className="text-sm whitespace-pre-line">{r.message}</p>
                </Panel>
              )}
              <Panel title="Angebote zu dieser Anfrage">
                {r.quotes.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{area === "portal" ? "Wir erstellen Ihr Angebot – Sie werden benachrichtigt." : "Noch kein Angebot erstellt."}</p>
                ) : (
                  <ul className="space-y-2">
                    {r.quotes.map((x) => (
                      <li key={x.id}>
                        <Link href={`/${area}/angebote/${x.id}`} className="flex items-center justify-between gap-3 rounded-xl border p-3 text-sm hover:border-primary/40">
                          <span>
                            <span className="block font-medium tabular">{x.quoteNumber}</span>
                            <span className="text-xs text-muted-foreground">gültig bis {fmtDate(x.validUntil)}</span>
                          </span>
                          <span className="text-right">
                            <span className="block font-medium tabular">{money(x.netCents)}</span>
                            <StatusBadge map={QUOTE_STATUS} value={x.status} />
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>
          </div>
        </>
      )}
    </QueryView>
  );
}

/** Innendienst: Angebot zu einer Anfrage erstellen */
function CreateQuoteForm({ request, base }: { request: QuoteRequestDetail; base: string }) {
  const router = useRouter();
  const [rows, setRows] = useState(
    request.items.map((it) => ({
      variantId: it.variantId,
      name: it.name,
      sku: it.sku,
      quantity: String(it.quantity),
      price: centsToInput(it.targetPriceCents ?? it.currentUnitPriceCents ?? 0),
      current: it.currentUnitPriceCents,
    })),
  );
  const [validUntil, setValidUntil] = useState(addDaysIso(30));
  const [note, setNote] = useState("Preise gelten für die angefragten Mengen, Lieferung frei Haus.");
  const create = useAction(
    () =>
      api<{ id: string }>("/quotes", {
        method: "POST",
        body: {
          companyId: request.companyId,
          quoteRequestId: request.id,
          validUntil,
          note: note.trim() || undefined,
          items: rows.map((r) => ({ variantId: r.variantId, quantity: Math.floor(Number(r.quantity)), unitPriceCents: parseEuro(r.price) ?? 0 })),
        },
      }),
    { success: "Angebot erstellt und an den Kunden gesendet.", invalidate: [["quote-request", request.id], ["quote-requests"], ["quotes"]], onSuccess: (r) => router.push(`${base}/angebote/${r.id}`) },
  );
  const total = rows.reduce((s, r) => s + (parseEuro(r.price) ?? 0) * (Number(r.quantity) || 0), 0);
  const valid = rows.every((r) => Number(r.quantity) > 0 && (parseEuro(r.price) ?? 0) > 0) && validUntil >= addDaysIso(0);
  return (
    <Panel title="Angebot erstellen" description="Preise je Einheit netto. Der Kunde kann das Angebot bis zum Ablauf annehmen.">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) create.mutate();
        }}
        className="space-y-4"
      >
        <ul className="divide-y">
          {rows.map((r, i) => {
            const cents = parseEuro(r.price);
            const diff = cents && r.current ? cents / r.current - 1 : null;
            return (
              <li key={r.variantId} className="grid gap-3 py-3 sm:grid-cols-[1fr_100px_130px] sm:items-end">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{r.name}</p>
                  <p className="text-xs text-muted-foreground tabular">
                    {r.sku} · Kundenpreis {money(r.current)}
                    {diff !== null && Math.abs(diff) >= 0.001 && <span className={diff < 0 ? "text-promo" : ""}> · {diff < 0 ? "−" : "+"}{percent(Math.abs(diff), 1)}</span>}
                  </p>
                </div>
                <Field label="Menge" htmlFor={`cq-${i}`}>
                  <Input id={`cq-${i}`} type="number" min={1} value={r.quantity} onChange={(e) => setRows((l) => l.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} />
                </Field>
                <Field label="Preis (€)" htmlFor={`cp-${i}`}>
                  <Input id={`cp-${i}`} inputMode="decimal" value={r.price} onChange={(e) => setRows((l) => l.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} />
                </Field>
              </li>
            );
          })}
        </ul>
        <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
          <Field label="Gültig bis" htmlFor="valid" required>
            <Input id="valid" type="date" min={addDaysIso(0)} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
          </Field>
          <Field label="Hinweis im Angebot" htmlFor="note">
            <Input id="note" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <p className="text-sm">
            Angebotssumme netto <span className="ml-1 font-semibold tabular">{money(Math.round(total))}</span>
          </p>
          <SubmitButton pending={create.isPending} disabled={!valid}>
            <FileSignature /> Angebot senden
          </SubmitButton>
        </div>
      </form>
    </Panel>
  );
}

/* ------------------------------------------------------------------ Angebots-Detail */

export function QuoteDetailView({ id, area }: { id: string; area: Area }) {
  const q = useQuery({ queryKey: ["quote", id], queryFn: () => api<QuoteDetail>(`/quotes/${id}`) });
  const decline = useAction((reason: string) => api(`/quotes/${id}/decline`, { method: "POST", body: { reason: reason || undefined } }), {
    success: "Angebot abgelehnt.",
    invalidate: [["quote", id], ["quotes"]],
  });
  return (
    <QueryView query={q}>
      {(x) => {
        const open = x.status === "sent";
        const vat = x.items.reduce((s, it) => s + Math.round((it.unitPriceCents * it.quantity * it.vatRate) / 100), 0);
        return (
          <>
            <PageHeader
              back={{ href: `/${area}/angebote?tab=angebote`, label: "Angebote und Anfragen" }}
              title={`Angebot ${x.quoteNumber}`}
              meta={
                <>
                  <StatusBadge map={QUOTE_STATUS} value={x.status} />
                  <span className="text-sm text-muted-foreground">
                    vom {fmtDate(x.createdAt)} · gültig bis {fmtDate(x.validUntil)}
                    {area !== "portal" && ` · ${x.company.name}`}
                  </span>
                </>
              }
              actions={
                <>
                  <Button asChild variant="outline">
                    <a href={fileUrl(`/quotes/${x.id}/pdf`)} target="_blank" rel="noreferrer">
                      <FileText /> PDF
                    </a>
                  </Button>
                  {area === "portal" && open && (
                    <ActionDialog
                      trigger={
                        <Button variant="outline">
                          <XCircle /> Ablehnen
                        </Button>
                      }
                      title="Angebot ablehnen?"
                      description="Der Innendienst wird informiert. Sie können jederzeit ein neues Angebot anfragen."
                      confirmLabel="Ablehnen"
                      destructive
                      reason={{ label: "Grund (optional)", placeholder: "z. B. Veranstaltung abgesagt" }}
                      onConfirm={(r) => decline.mutateAsync(r)}
                      pending={decline.isPending}
                    />
                  )}
                </>
              }
            />
            <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
              <div className="space-y-6">
                <Panel title="Positionen" bodyClassName="p-0">
                  <ul className="divide-y">
                    {x.items.map((it) => (
                      <li key={it.id} className="flex items-center justify-between gap-4 px-5 py-3">
                        <div className="min-w-0">
                          <p className="font-medium">{it.name}</p>
                          <p className="text-xs text-muted-foreground tabular">
                            {it.sku} · {number(it.quantity)} × {money(it.unitPriceCents)}
                          </p>
                        </div>
                        <span className="font-medium tabular">{money(it.unitPriceCents * it.quantity)}</span>
                      </li>
                    ))}
                  </ul>
                  <dl className="space-y-1 border-t px-5 py-4 text-sm">
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">Netto</dt>
                      <dd className="tabular">{money(x.netCents)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">USt.</dt>
                      <dd className="tabular">{money(vat)}</dd>
                    </div>
                    <div className="flex justify-between font-semibold">
                      <dt>Gesamt brutto</dt>
                      <dd className="tabular">{money(x.netCents + vat)}</dd>
                    </div>
                  </dl>
                </Panel>
                {x.note && (
                  <Panel title="Hinweise">
                    <p className="text-sm whitespace-pre-line">{x.note}</p>
                  </Panel>
                )}
              </div>
              <div className="space-y-6">
                {area === "portal" && open ? (
                  <AcceptQuote quote={x} />
                ) : (
                  <Panel title="Status">
                    <KeyValues
                      items={[
                        ["Status", <StatusBadge key="s" map={QUOTE_STATUS} value={x.status} />],
                        ["Gültig bis", fmtDate(x.validUntil)],
                        ...(x.acceptedAt ? ([["Angenommen am", fmtDateTime(x.acceptedAt)]] as [React.ReactNode, React.ReactNode][]) : []),
                        ...(x.orderId
                          ? ([["Bestellung", <Link key="o" href={`/${area}/bestellungen/${x.orderId}`} className="text-primary hover:underline">anzeigen</Link>]] as [React.ReactNode, React.ReactNode][])
                          : []),
                        ...(x.quoteRequestId
                          ? ([["Anfrage", <Link key="r" href={`/${area}/angebote/anfragen/${x.quoteRequestId}`} className="text-primary hover:underline">anzeigen</Link>]] as [React.ReactNode, React.ReactNode][])
                          : []),
                      ]}
                    />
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

function AcceptQuote({ quote }: { quote: QuoteDetail }) {
  const router = useRouter();
  const qc = useQueryClient();
  const addresses = useQuery({ queryKey: ["company", "addresses"], queryFn: () => api<Address[]>("/company/addresses") });
  const costCenters = useQuery({ queryKey: ["company", "cost-centers"], queryFn: () => api<CostCenter[]>("/company/cost-centers") });
  const idemKey = useMemo(() => newIdempotencyKey(), []);
  const [form, setForm] = useState({ shippingAddressId: "", billingAddressId: "", costCenterId: "", customerReference: "", agb: false });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const shipping = addresses.data?.filter((a) => a.type === "shipping") ?? [];
  const billing = addresses.data?.filter((a) => a.type === "billing") ?? [];
  const ship = form.shippingAddressId || (shipping.find((a) => a.isDefault) ?? shipping[0])?.id || "";
  const bill = form.billingAddressId || (billing.find((a) => a.isDefault) ?? billing[0])?.id || "";

  return (
    <Panel title="Angebot annehmen" description="Die Bestellung wird zum vereinbarten Preis angelegt.">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!form.agb || !ship || !bill) return;
          setError(null);
          setPending(true);
          try {
            const r = await api<{ orderId: string }>(`/quotes/${quote.id}/accept`, {
              method: "POST",
              idempotencyKey: idemKey,
              body: { shippingAddressId: ship, billingAddressId: bill, costCenterId: form.costCenterId || null, customerReference: form.customerReference.trim() || null, acceptAgb: true },
            });
            await Promise.all([qc.invalidateQueries({ queryKey: ["quote", quote.id] }), qc.invalidateQueries({ queryKey: ["orders"] })]);
            router.push(`/portal/bestellungen/${r.orderId}`);
          } catch (err) {
            setError(errorMessage(err));
            setPending(false);
          }
        }}
      >
        <Field label="Lieferadresse" htmlFor="ship" required>
          <select id="ship" className={selectClass} value={ship} onChange={(e) => setForm({ ...form, shippingAddressId: e.target.value })}>
            {shipping.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label} – {a.city}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Rechnungsadresse" htmlFor="bill" required>
          <select id="bill" className={selectClass} value={bill} onChange={(e) => setForm({ ...form, billingAddressId: e.target.value })}>
            {billing.map((a) => (
              <option key={a.id} value={a.id}>
                {a.recipient} – {a.city}
              </option>
            ))}
          </select>
        </Field>
        {(costCenters.data?.length ?? 0) > 0 && (
          <Field label="Kostenstelle" htmlFor="cc">
            <select id="cc" className={selectClass} value={form.costCenterId} onChange={(e) => setForm({ ...form, costCenterId: e.target.value })}>
              <option value="">keine</option>
              {costCenters.data!.filter((c) => c.isActive).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Ihre Bestellnummer" htmlFor="ref">
          <Input id="ref" maxLength={60} value={form.customerReference} onChange={(e) => setForm({ ...form, customerReference: e.target.value })} />
        </Field>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-[var(--primary)]" checked={form.agb} onChange={(e) => setForm({ ...form, agb: e.target.checked })} />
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
        <SubmitButton pending={pending} disabled={!form.agb || !ship || !bill} className="w-full">
          <CheckCircle2 /> Zahlungspflichtig bestellen · {money(quote.netCents)} netto
        </SubmitButton>
        <ToneBadge tone="info">Festpreis bis {fmtDate(quote.validUntil)}</ToneBadge>
      </form>
    </Panel>
  );
}

export function NewQuoteRequestButton() {
  return (
    <Button asChild>
      <Link href="/portal/angebote/neu">
        <Plus /> Angebot anfragen
      </Link>
    </Button>
  );
}
