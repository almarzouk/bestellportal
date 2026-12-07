"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileText, RotateCcw, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DataTable, FilterSelect, Pagination, SearchBox, Toolbar, useListParams } from "@/components/app/data-table";
import { ActionDialog, errorMessage, Field, selectClass, SubmitButton, useAction } from "@/components/app/form";
import { KeyValues, Money, PageHeader, Panel, StatusBadge } from "@/components/app/page";
import { EmptyState, QueryView } from "@/components/app/states";
import type { Area } from "@/components/finance/finance";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, fileUrl, type Paged } from "@/lib/api";
import { fmtDate, fmtDateTime, money, number } from "@/lib/format";
import { RETURN_REASON, RETURN_STATUS } from "@/lib/labels";
import type { OrderDetail } from "@/lib/types";

interface ReturnListItem {
  id: string;
  returnNumber: string;
  status: string;
  reason: string;
  createdAt: string;
  orderId: string;
  orderNumber: string;
  companyName: string;
  requestedBy: string;
}

interface ReturnDetail {
  id: string;
  returnNumber: string;
  companyId: string;
  orderId: string;
  reason: string;
  description: string;
  photoUrls: string[];
  status: string;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  order: { orderNumber: string; companyName: string };
  items: { id: string; orderItemId: string; quantity: number; sku: string; name: string; unitPriceCents: number; vatRate: number }[];
  creditNote: { id: string; creditNoteNumber: string; grossCents: number; issueDate: string } | null;
  value: { netCents: number; vatCents: number; grossCents: number };
}

export function ReturnList({ area }: { area: Area }) {
  const params = useListParams();
  const query = { page: params.page, pageSize: 20, q: params.get("q"), status: params.get("status") };
  const q = useQuery({ queryKey: ["returns", query], queryFn: () => api<Paged<ReturnListItem>>("/return-requests", { query }), placeholderData: (p) => p });
  return (
    <>
      <Toolbar>
        <SearchBox value={params.get("q")} onChange={(v) => params.set({ q: v })} placeholder={area === "intern" ? "Reklamations-, Bestellnr. oder Kunde" : "Reklamations- oder Bestellnummer"} />
        <FilterSelect label="Status" value={params.get("status")} onChange={(status) => params.set({ status })} options={Object.entries(RETURN_STATUS).map(([value, s]) => ({ value, label: s.label }))} />
      </Toolbar>
      <QueryView
        query={q}
        empty={<EmptyState icon={RotateCcw} title="Keine Reklamationen" hint={area === "portal" ? "Reklamationen starten Sie direkt in einer gelieferten Bestellung." : "Passen Sie Suche oder Filter an."} />}
      >
        {(d) => (
          <>
            <DataTable
              caption="Reklamationen"
              rows={d.items}
              rowKey={(r) => r.id}
              href={(r) => `/${area}/retouren/${r.id}`}
              columns={[
                { key: "nr", header: "Reklamation", primary: true, cell: (r) => <span className="tabular">{r.returnNumber}</span> },
                ...(area === "intern" ? [{ key: "co", header: "Kunde", cell: (r: ReturnListItem) => <span className="block max-w-56 truncate">{r.companyName}</span> }] : []),
                { key: "order", header: "Bestellung", cell: (r) => <span className="tabular">{r.orderNumber}</span> },
                { key: "date", header: "Datum", cell: (r) => fmtDate(r.createdAt) },
                { key: "reason", header: "Grund", hideOnMobile: true, cell: (r) => RETURN_REASON[r.reason] ?? r.reason },
                { key: "by", header: "Gemeldet von", hideOnMobile: true, cell: (r) => r.requestedBy },
                { key: "status", header: "Status", cell: (r) => <StatusBadge map={RETURN_STATUS} value={r.status} /> },
              ]}
            />
            <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={(page) => params.set({ page }, false)} />
          </>
        )}
      </QueryView>
    </>
  );
}

export function ReturnDetailView({ id, area }: { id: string; area: Area }) {
  const q = useQuery({ queryKey: ["return", id], queryFn: () => api<ReturnDetail>(`/return-requests/${id}`) });
  const [restock, setRestock] = useState(true);
  const decide = useAction(
    (v: { decision: "approve" | "reject"; note: string }) => api(`/return-requests/${id}/decide`, { method: "POST", body: { ...v, restock } }),
    { success: "Entscheidung gespeichert.", invalidate: [["return", id], ["returns"], ["credit-notes"]] },
  );
  return (
    <QueryView query={q}>
      {(r) => (
        <>
          <PageHeader
            back={{ href: `/${area}/retouren`, label: "Alle Reklamationen" }}
            title={`Reklamation ${r.returnNumber}`}
            meta={
              <>
                <StatusBadge map={RETURN_STATUS} value={r.status} />
                <span className="text-sm text-muted-foreground">
                  vom {fmtDateTime(r.createdAt)}
                  {area === "intern" && ` · ${r.order.companyName}`}
                </span>
              </>
            }
          />
          <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
            <div className="space-y-6">
              <Panel title="Beanstandete Positionen" bodyClassName="p-0">
                <ul className="divide-y">
                  {r.items.map((it) => (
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
                <div className="flex justify-between border-t px-5 py-4 text-sm">
                  <span className="text-muted-foreground">Warenwert brutto</span>
                  <span className="font-semibold tabular">{money(r.value.grossCents)}</span>
                </div>
              </Panel>
              <Panel title="Beschreibung">
                <p className="text-sm whitespace-pre-line">{r.description}</p>
                {r.photoUrls.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2 text-sm">
                    {r.photoUrls.map((u, i) => (
                      <li key={u}>
                        <a href={u} target="_blank" rel="noreferrer noopener" className="text-primary underline">
                          Foto {i + 1}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>
            <div className="space-y-6">
              <Panel title="Details">
                <KeyValues
                  items={[
                    ["Bestellung", <Link key="o" href={`/${area}/bestellungen/${r.orderId}`} className="text-primary tabular hover:underline">{r.order.orderNumber}</Link>],
                    ["Grund", RETURN_REASON[r.reason] ?? r.reason],
                    ...(r.decidedAt ? ([["Entschieden am", fmtDateTime(r.decidedAt)]] as [React.ReactNode, React.ReactNode][]) : []),
                    ...(r.decisionNote ? ([["Hinweis", r.decisionNote]] as [React.ReactNode, React.ReactNode][]) : []),
                  ]}
                />
              </Panel>
              {r.creditNote && (
                <Panel title="Gutschrift">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span>
                      <span className="block font-medium tabular">{r.creditNote.creditNoteNumber}</span>
                      <span className="text-muted-foreground">{fmtDate(r.creditNote.issueDate)}</span>
                    </span>
                    <span className="text-right">
                      <Money cents={r.creditNote.grossCents} strong />
                      <Button asChild variant="ghost" size="sm" className="mt-1">
                        <a href={fileUrl(`/credit-notes/${r.creditNote.id}/pdf`)} target="_blank" rel="noreferrer">
                          <FileText /> PDF
                        </a>
                      </Button>
                    </span>
                  </div>
                </Panel>
              )}
              {area === "portal" && r.status === "requested" && (
                <p className="rounded-2xl border bg-info-soft px-4 py-3 text-sm text-info">Wir prüfen Ihre Reklamation und melden uns innerhalb von zwei Werktagen.</p>
              )}
              {area === "intern" && r.status === "requested" && (
                <Panel title="Entscheiden" description="Bei Annahme entsteht automatisch eine Gutschrift, der Kreditrahmen wird entlastet.">
                  <label className="mb-4 flex items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={restock} onChange={(e) => setRestock(e.target.checked)} />
                    Ware wieder einlagern
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <ActionDialog
                      trigger={
                        <Button>
                          <CheckCircle2 /> Anerkennen
                        </Button>
                      }
                      title="Reklamation anerkennen"
                      description={`Gutschrift über ${money(r.value.grossCents)} wird erstellt.`}
                      confirmLabel="Anerkennen und gutschreiben"
                      reason={{ label: "Hinweis an den Kunden", required: true, placeholder: "Gutschrift erteilt, Ware wird abgeholt." }}
                      onConfirm={(note) => decide.mutateAsync({ decision: "approve", note })}
                      pending={decide.isPending}
                    />
                    <ActionDialog
                      trigger={
                        <Button variant="outline">
                          <XCircle /> Ablehnen
                        </Button>
                      }
                      title="Reklamation ablehnen"
                      confirmLabel="Ablehnen"
                      destructive
                      reason={{ label: "Begründung", required: true, minLength: 10, placeholder: "z. B. Reklamationsfrist überschritten" }}
                      onConfirm={(note) => decide.mutateAsync({ decision: "reject", note })}
                      pending={decide.isPending}
                    />
                  </div>
                </Panel>
              )}
            </div>
          </div>
        </>
      )}
    </QueryView>
  );
}

/** Kunde: Reklamation zu einer gelieferten Bestellung */
export function ReturnForm({ orderId }: { orderId: string }) {
  const router = useRouter();
  const qc = useQueryClient();
  const order = useQuery({ queryKey: ["order", orderId], queryFn: () => api<OrderDetail>(`/orders/${orderId}`), enabled: !!orderId });
  const [qty, setQty] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("damaged");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (!orderId) return <EmptyState icon={RotateCcw} title="Keine Bestellung gewählt" hint="Öffnen Sie eine gelieferte Bestellung und wählen Sie dort „Reklamieren“." />;

  return (
    <QueryView query={order}>
      {(o) => {
        const items = o.items.filter((i) => i.shippedQuantity > 0);
        const lines = items.map((i) => ({ orderItemId: i.id, quantity: Math.floor(Number(qty[i.id] || 0)) })).filter((l) => l.quantity > 0);
        const tooMany = items.some((i) => Number(qty[i.id] || 0) > i.shippedQuantity);
        const valid = lines.length > 0 && !tooMany && description.trim().length >= 10;
        return (
          <form
            className="grid gap-6 lg:grid-cols-[1fr_360px]"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!valid) return;
              setError(null);
              setPending(true);
              try {
                const r = await api<{ id: string }>("/return-requests", { method: "POST", body: { orderId, reason, description: description.trim(), items: lines } });
                await qc.invalidateQueries({ queryKey: ["returns"] });
                router.push(`/portal/retouren/${r.id}`);
              } catch (err) {
                setError(errorMessage(err));
                setPending(false);
              }
            }}
          >
            <Panel title={`Positionen aus ${o.orderNumber}`} description="Geben Sie die Menge an, die Sie reklamieren möchten.">
              {items.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aus dieser Bestellung wurde noch nichts geliefert.</p>
              ) : (
                <ul className="divide-y">
                  {items.map((i) => (
                    <li key={i.id} className="grid gap-3 py-3 sm:grid-cols-[1fr_120px] sm:items-end">
                      <div className="min-w-0">
                        <p className="text-sm font-medium">{i.name}</p>
                        <p className="text-xs text-muted-foreground tabular">
                          {i.sku} · geliefert {number(i.shippedQuantity)} · {money(i.unitPriceCents)} je Einheit
                        </p>
                      </div>
                      <Field label="Menge" htmlFor={`r-${i.id}`} error={Number(qty[i.id] || 0) > i.shippedQuantity ? `max. ${i.shippedQuantity}` : undefined}>
                        <Input id={`r-${i.id}`} type="number" min={0} max={i.shippedQuantity} value={qty[i.id] ?? ""} placeholder="0" onChange={(e) => setQty({ ...qty, [i.id]: e.target.value })} />
                      </Field>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel title="Was ist passiert?">
              <div className="space-y-4">
                <Field label="Grund" htmlFor="reason" required>
                  <select id="reason" className={selectClass} value={reason} onChange={(e) => setReason(e.target.value)}>
                    {Object.entries(RETURN_REASON).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Beschreibung" htmlFor="desc" required hint="Mindestens 10 Zeichen">
                  <Textarea id="desc" rows={5} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="z. B. Karton beschädigt, 3 Teller zerbrochen" />
                </Field>
                {error && (
                  <p role="alert" className="rounded-xl bg-destructive-soft px-3 py-2 text-sm text-destructive">
                    {error}
                  </p>
                )}
                <SubmitButton pending={pending} disabled={!valid} className="w-full">
                  Reklamation absenden
                </SubmitButton>
              </div>
            </Panel>
          </form>
        );
      }}
    </QueryView>
  );
}
