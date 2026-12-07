"use client";

import { useQuery } from "@tanstack/react-query";
import { CalendarClock, FileText, PackageX, Truck, XCircle } from "lucide-react";
import Link from "next/link";
import { Suspense, useState } from "react";
import { DataTable, Pagination, SearchBox, Toolbar, useListParams } from "@/components/app/data-table";
import { ActionDialog, Field, SubmitButton, useAction } from "@/components/app/form";
import { PageHeader, StatusBadge, ToneBadge } from "@/components/app/page";
import { EmptyState, QueryView } from "@/components/app/states";
import { UrlTabs, useTab } from "@/components/app/url-tabs";
import { OrderList } from "@/components/orders/order-list";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, fileUrl, type Paged } from "@/lib/api";
import { fmtDate, fmtDateTime, money, number, todayIso } from "@/lib/format";
import { ORDER_STATUS, SHIPMENT_STATUS } from "@/lib/labels";
import { cn } from "@/lib/utils";

interface QueueEntry {
  status: string;
  count: number;
  netCents: number;
}

interface Backorder {
  id: string;
  quantity: number;
  expectedDate: string | null;
  createdAt: string;
  sku: string;
  name: string;
  orderId: string;
  orderNumber: string;
  companyName: string;
  onHand: number;
}

interface Shipment {
  id: string;
  shipmentNumber: string;
  carrier: string;
  trackingNumber: string | null;
  status: string;
  shippedAt: string;
  deliveredAt: string | null;
  orderId: string;
  orderNumber: string;
  companyName: string;
}

const PIPELINE = ["credit_hold", "awaiting_prepayment", "submitted", "confirmed", "partially_shipped", "shipped"];

function Pipeline() {
  const q = useQuery({ queryKey: ["fulfilment", "queue"], queryFn: () => api<QueueEntry[]>("/fulfilment/queue") });
  const by = new Map((q.data ?? []).map((e) => [e.status, e]));
  return (
    <ol className="mb-6 grid gap-3 sm:grid-cols-3 xl:grid-cols-6" aria-label="Auftragseingang nach Status">
      {PIPELINE.map((s) => {
        const e = by.get(s);
        const tone = ORDER_STATUS[s]!.tone;
        return (
          <li key={s}>
            <Link
              href={`/intern/bestellungen?status=${s}`}
              className={cn(
                "block rounded-2xl border bg-card p-4 shadow-[var(--shadow-card)] transition-colors hover:border-primary/40",
                tone === "warning" && (e?.count ?? 0) > 0 && "border-warning/40 bg-warning-soft/40",
              )}
            >
              <span className="block text-xs text-muted-foreground">{ORDER_STATUS[s]!.label}</span>
              <span className="mt-1 block text-2xl font-semibold tabular">{q.isPending ? "…" : number(e?.count ?? 0)}</span>
              <span className="block text-xs text-muted-foreground tabular">{money(e?.netCents ?? 0)}</span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

function BackorderDateDialog({ b }: { b: Backorder }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(b.expectedDate ?? todayIso());
  const save = useAction(() => api(`/fulfilment/backorders/${b.id}`, { method: "PATCH", body: { expectedDate: date } }), {
    success: "Liefertermin aktualisiert, der Kunde wird informiert.",
    invalidate: [["backorders"]],
    onSuccess: () => setOpen(false),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <CalendarClock /> Termin
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Erwarteter Liefertermin</DialogTitle>
          <DialogDescription>
            {b.name} · {number(b.quantity)} offen aus {b.orderNumber}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field label="Datum" htmlFor="bo-date" required>
            <Input id="bo-date" type="date" min={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Abbrechen
            </Button>
            <SubmitButton pending={save.isPending}>Speichern</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Backorders() {
  const params = useListParams();
  const query = { page: params.page, pageSize: 20, q: params.get("q") };
  const q = useQuery({ queryKey: ["backorders", query], queryFn: () => api<Paged<Backorder>>("/fulfilment/backorders", { query }), placeholderData: (p) => p });
  const cancel = useAction((id: string) => api(`/fulfilment/backorders/${id}`, { method: "PATCH", body: { status: "cancelled" } }), { success: "Rückstand storniert.", invalidate: [["backorders"]] });
  const today = todayIso();
  return (
    <>
      <Toolbar>
        <SearchBox value={params.get("q")} onChange={(v) => params.set({ q: v })} placeholder="Artikel, Bestellung oder Kunde" />
      </Toolbar>
      <QueryView query={q} empty={<EmptyState icon={PackageX} title="Keine offenen Rückstände" />}>
        {(d) => (
          <>
            <DataTable
              caption="Offene Rückstände"
              rows={d.items}
              rowKey={(b) => b.id}
              columns={[
                {
                  key: "item",
                  header: "Artikel",
                  primary: true,
                  cell: (b) => (
                    <span className="block max-w-80">
                      <span className="block truncate font-medium">{b.name}</span>
                      <span className="text-xs text-muted-foreground tabular">{b.sku}</span>
                    </span>
                  ),
                },
                {
                  key: "order",
                  header: "Bestellung",
                  cell: (b) => (
                    <Link href={`/intern/bestellungen/${b.orderId}`} className="text-primary tabular hover:underline">
                      {b.orderNumber}
                    </Link>
                  ),
                },
                { key: "co", header: "Kunde", hideOnMobile: true, cell: (b) => <span className="block max-w-48 truncate">{b.companyName}</span> },
                { key: "qty", header: "Offen", align: "right", cell: (b) => number(b.quantity) },
                {
                  key: "stock",
                  header: "Lager",
                  align: "right",
                  cell: (b) => (b.onHand >= b.quantity ? <ToneBadge tone="success">{number(b.onHand)} – lieferbar</ToneBadge> : <span className="tabular">{number(b.onHand)}</span>),
                },
                {
                  key: "date",
                  header: "Erwartet",
                  cell: (b) => <span className={cn(b.expectedDate && b.expectedDate < today && "font-medium text-destructive")}>{fmtDate(b.expectedDate)}</span>,
                },
                {
                  key: "act",
                  header: <span className="sr-only">Aktionen</span>,
                  align: "right",
                  cell: (b) => (
                    <span className="flex justify-end gap-1">
                      <BackorderDateDialog b={b} />
                      <ActionDialog
                        trigger={
                          <Button variant="ghost" size="icon" aria-label={`Rückstand ${b.sku} stornieren`}>
                            <XCircle />
                          </Button>
                        }
                        title="Rückstand stornieren?"
                        description={`${number(b.quantity)} × ${b.name} werden nicht mehr geliefert. Der Kreditrahmen wird entsprechend entlastet.`}
                        confirmLabel="Stornieren"
                        destructive
                        onConfirm={() => cancel.mutateAsync(b.id)}
                        pending={cancel.isPending}
                      />
                    </span>
                  ),
                },
              ]}
            />
            <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={(page) => params.set({ page }, false)} />
          </>
        )}
      </QueryView>
    </>
  );
}

function Shipments() {
  const params = useListParams();
  const query = { page: params.page, pageSize: 20, q: params.get("q") };
  const q = useQuery({ queryKey: ["shipments", query], queryFn: () => api<Paged<Shipment>>("/shipments", { query }), placeholderData: (p) => p });
  const delivered = useAction((id: string) => api(`/shipments/${id}/delivered`, { method: "POST" }), { success: "Zustellung bestätigt.", invalidate: [["shipments"], ["orders"]] });
  return (
    <>
      <Toolbar>
        <SearchBox value={params.get("q")} onChange={(v) => params.set({ q: v })} placeholder="Lieferschein, Sendungsnr. oder Kunde" />
      </Toolbar>
      <QueryView query={q} empty={<EmptyState icon={Truck} title="Keine Lieferungen" />}>
        {(d) => (
          <>
            <DataTable
              caption="Lieferungen"
              rows={d.items}
              rowKey={(s) => s.id}
              columns={[
                { key: "nr", header: "Lieferschein", primary: true, cell: (s) => <span className="font-medium tabular">{s.shipmentNumber}</span> },
                {
                  key: "order",
                  header: "Bestellung",
                  cell: (s) => (
                    <Link href={`/intern/bestellungen/${s.orderId}`} className="text-primary tabular hover:underline">
                      {s.orderNumber}
                    </Link>
                  ),
                },
                { key: "co", header: "Kunde", hideOnMobile: true, cell: (s) => <span className="block max-w-48 truncate">{s.companyName}</span> },
                {
                  key: "carrier",
                  header: "Versand",
                  hideOnMobile: true,
                  cell: (s) => (
                    <span>
                      {s.carrier}
                      {s.trackingNumber && <span className="block text-xs text-muted-foreground tabular">{s.trackingNumber}</span>}
                    </span>
                  ),
                },
                { key: "date", header: "Versandt", cell: (s) => fmtDateTime(s.shippedAt) },
                { key: "status", header: "Status", cell: (s) => <StatusBadge map={SHIPMENT_STATUS} value={s.status} /> },
                {
                  key: "act",
                  header: <span className="sr-only">Aktionen</span>,
                  align: "right",
                  cell: (s) => (
                    <span className="flex justify-end gap-1">
                      <Button asChild variant="ghost" size="sm">
                        <a href={fileUrl(`/shipments/${s.id}/delivery-note.pdf`)} target="_blank" rel="noreferrer" aria-label={`Lieferschein ${s.shipmentNumber} als PDF`}>
                          <FileText /> PDF
                        </a>
                      </Button>
                      {s.status === "shipped" && (
                        <Button variant="outline" size="sm" onClick={() => delivered.mutate(s.id)} disabled={delivered.isPending}>
                          Zugestellt
                        </Button>
                      )}
                    </span>
                  ),
                },
              ]}
            />
            <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={(page) => params.set({ page }, false)} />
          </>
        )}
      </QueryView>
    </>
  );
}

function Inner() {
  const tab = useTab(["versandbereit", "rueckstaende", "lieferungen"]);
  return (
    <>
      <Pipeline />
      <UrlTabs
        current={tab}
        tabs={[
          { value: "versandbereit", label: "Versandbereit" },
          { value: "rueckstaende", label: "Rückstände" },
          { value: "lieferungen", label: "Lieferungen" },
        ]}
      />
      {tab === "versandbereit" && <OrderList base="/intern/bestellungen" showCompany fixed={{ status: "confirmed" }} />}
      {tab === "rueckstaende" && <Backorders />}
      {tab === "lieferungen" && <Shipments />}
    </>
  );
}

export default function ShippingPage() {
  return (
    <>
      <PageHeader title="Versand" description="Auftragseingang, versandbereite Bestellungen, Rückstände und Lieferungen." />
      <Suspense>
        <Inner />
      </Suspense>
    </>
  );
}
