"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { CheckCircle2, CircleDot, Download, FileCode2, FileText, PackageCheck, RefreshCcw, RotateCcw, Truck, Undo2, XCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ActionDialog, useAction } from "@/components/app/form";
import { AddressBlock, KeyValues, Money, PageHeader, Panel, StatusBadge, ToneBadge } from "@/components/app/page";
import { ErrorState, LoadingState } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, fileUrl } from "@/lib/api";
import { fmtDate, fmtDateTime, money, number } from "@/lib/format";
import { APPROVAL_STATUS, CARRIERS, INVOICE_STATUS, ORDER_STATUS, PRICE_SOURCE, SHIPMENT_STATUS } from "@/lib/labels";
import { qk } from "@/lib/queries";
import type { OrderDetail } from "@/lib/types";
import { selectClass, SubmitButton, toastError } from "@/components/app/form";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";

function ShipmentDialog({ order }: { order: OrderDetail }) {
  const qc = useQueryClient();
  const open = order.items.filter((i) => i.quantity > i.shippedQuantity);
  const [carrier, setCarrier] = useState<string>("DHL");
  const [tracking, setTracking] = useState("");
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(open.map((i) => [i.id, i.quantity - i.shippedQuantity])));
  const [show, setShow] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <Dialog open={show} onOpenChange={setShow}>
      <DialogTrigger asChild>
        <Button>
          <Truck /> Lieferung erfassen
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Lieferung erfassen</DialogTitle>
          <DialogDescription>Mengen je Position. Nicht gelieferte Reste bleiben als Rückstand offen. Rechnung und Lieferschein werden automatisch erstellt.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const items = Object.entries(qty)
              .filter(([, q]) => q > 0)
              .map(([orderItemId, quantity]) => ({ orderItemId, quantity }));
            if (!items.length) return;
            setPending(true);
            try {
              const r = await api<{ shipment: { shipmentNumber: string }; invoice: { invoiceNumber: string } | null }>(`/orders/${order.id}/shipments`, {
                method: "POST",
                body: { carrier, trackingNumber: tracking.trim() || undefined, items },
              });
              toast.success(`Lieferschein ${r.shipment.shipmentNumber} erstellt${r.invoice ? `, Rechnung ${r.invoice.invoiceNumber}` : ""}`);
              setShow(false);
              qc.invalidateQueries({ queryKey: ["order", order.id] });
              qc.invalidateQueries({ queryKey: ["orders"] });
            } catch (err) {
              toastError(err);
            } finally {
              setPending(false);
            }
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1.5 text-sm font-medium">
              Versanddienst
              <select className={selectClass} value={carrier} onChange={(e) => setCarrier(e.target.value)}>
                {CARRIERS.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              Sendungsnummer
              <Input value={tracking} onChange={(e) => setTracking(e.target.value)} maxLength={60} />
            </label>
          </div>
          <div className="max-h-80 overflow-y-auto rounded-xl border scrollbar-thin">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Artikel</th>
                  <th className="px-3 py-2 text-right font-medium">Offen</th>
                  <th className="px-3 py-2 text-right font-medium">Liefern</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {open.map((i) => (
                  <tr key={i.id}>
                    <td className="px-3 py-2">
                      <span className="block font-medium">{i.name}</span>
                      <span className="text-xs text-muted-foreground tabular">{i.sku}</span>
                    </td>
                    <td className="px-3 py-2 text-right tabular">{number(i.quantity - i.shippedQuantity)}</td>
                    <td className="px-3 py-2 text-right">
                      <Input
                        type="number"
                        min={0}
                        max={i.quantity - i.shippedQuantity}
                        value={qty[i.id] ?? 0}
                        onChange={(e) => setQty((q) => ({ ...q, [i.id]: Math.max(0, Math.min(i.quantity - i.shippedQuantity, Number(e.target.value) || 0)) }))}
                        className="ml-auto h-9 w-24 text-right"
                        aria-label={`Liefermenge ${i.name}`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setShow(false)}>
              Abbrechen
            </Button>
            <SubmitButton pending={pending}>Lieferung buchen</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function OrderDetailView({ id, mode, base }: { id: string; mode: "customer" | "staff" | "field"; base: string }) {
  const router = useRouter();
  const q = useQuery({ queryKey: ["order", id], queryFn: () => api<OrderDetail>(`/orders/${id}`) });
  const inv = [["order", id], ["orders"], qk.credit, qk.cart];
  const cancel = useAction((reason: string) => api(`/orders/${id}/cancel`, { method: "POST", body: { reason } }), { success: "Bestellung storniert", invalidate: inv });
  const reorder = useAction(() => api(`/orders/${id}/reorder`, { method: "POST" }), {
    success: "Artikel in den Warenkorb gelegt",
    invalidate: [qk.cart],
    onSuccess: () => router.push(mode === "customer" ? "/portal/warenkorb" : base),
  });
  const prepay = useAction(() => api(`/orders/${id}/switch-to-prepayment`, { method: "POST" }), { success: "Auf Vorkasse umgestellt", invalidate: inv });
  const confirm = useAction(() => api(`/orders/${id}/confirm`, { method: "POST", body: {} }), { success: "Auftrag bestätigt", invalidate: inv });
  const release = useAction((comment: string) => api(`/orders/${id}/release-credit`, { method: "POST", body: { comment } }), { success: "Kreditsperre aufgehoben", invalidate: inv });
  const received = useAction((reference: string) => api(`/orders/${id}/prepayment-received`, { method: "POST", body: { reference } }), { success: "Zahlungseingang gebucht", invalidate: inv });
  const delivered = useAction((sid: string) => api(`/shipments/${sid}/delivered`, { method: "POST" }), { success: "Zustellung bestätigt", invalidate: inv });

  if (q.isPending) return <LoadingState rows={8} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const o = q.data;
  const shippable = mode === "staff" && (o.status === "confirmed" || o.status === "partially_shipped");
  const returnable = mode === "customer" && ["shipped", "completed", "partially_shipped"].includes(o.status);

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: base, label: "Alle Bestellungen" }}
        title={<span className="tabular">Bestellung {o.orderNumber}</span>}
        meta={
          <>
            <StatusBadge map={ORDER_STATUS} value={o.status} />
            {o.paymentMethod === "prepayment" && <ToneBadge tone="warning">Vorkasse</ToneBadge>}
            <span className="text-sm text-muted-foreground">vom {fmtDateTime(o.createdAt)}</span>
          </>
        }
        actions={
          <>
            <Button asChild variant="outline">
              <a href={fileUrl(`/orders/${o.id}/confirmation.pdf`)} target="_blank" rel="noreferrer">
                <Download /> Auftragsbestätigung
              </a>
            </Button>
            {mode === "customer" && (
              <Button variant="outline" onClick={() => reorder.mutate()} disabled={reorder.isPending}>
                <RefreshCcw /> Erneut bestellen
              </Button>
            )}
            {returnable && (
              <Button asChild variant="outline">
                <Link href={`/portal/retouren/neu?bestellung=${o.id}`}>
                  <Undo2 /> Retoure anmelden
                </Link>
              </Button>
            )}
            {mode === "customer" && o.status === "credit_hold" && (
              <Button variant="outline" onClick={() => prepay.mutate()} disabled={prepay.isPending}>
                Auf Vorkasse umstellen
              </Button>
            )}
            {o.canCancel && (
              <ActionDialog
                trigger={
                  <Button variant="outline" className="text-destructive">
                    <XCircle /> Stornieren
                  </Button>
                }
                title="Bestellung stornieren?"
                description="Reservierte Ware und Kreditrahmen werden freigegeben."
                confirmLabel="Stornieren"
                destructive
                reason={{ label: "Grund", required: true }}
                pending={cancel.isPending}
                onConfirm={(r) => cancel.mutateAsync(r)}
              />
            )}
            {mode === "staff" && o.status === "submitted" && (
              <Button onClick={() => confirm.mutate()} disabled={confirm.isPending}>
                <CheckCircle2 /> Auftrag bestätigen
              </Button>
            )}
            {mode === "staff" && o.status === "credit_hold" && (
              <ActionDialog
                trigger={<Button>Kreditsperre aufheben</Button>}
                title="Bestellung trotz Kreditüberschreitung freigeben?"
                description="Die Freigabe wird im Prüfprotokoll mit Begründung gespeichert."
                confirmLabel="Freigeben"
                reason={{ label: "Begründung", required: true }}
                pending={release.isPending}
                onConfirm={(r) => release.mutateAsync(r)}
              />
            )}
            {mode === "staff" && o.status === "awaiting_prepayment" && (
              <ActionDialog
                trigger={<Button>Zahlungseingang buchen</Button>}
                title="Vorkasse eingegangen"
                confirmLabel="Buchen"
                reason={{ label: "Zahlungsreferenz (Kontoauszug)", required: true, minLength: 2 }}
                pending={received.isPending}
                onConfirm={(r) => received.mutateAsync(r)}
              />
            )}
            {shippable && <ShipmentDialog order={o} />}
          </>
        }
      />

      {o.approval && o.approval.status === "pending" && (
        <div className="rounded-2xl border border-warning/30 bg-warning-soft p-4 text-sm text-warning" role="status">
          <p className="font-medium">Diese Bestellung wartet auf eine interne Freigabe.</p>
          <ul className="mt-1 list-disc pl-5">
            {o.approval.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <Panel title="Positionen" bodyClassName="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground uppercase">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Artikel</th>
                    <th className="px-4 py-2.5 text-right font-medium">Menge</th>
                    <th className="hidden px-4 py-2.5 text-right font-medium sm:table-cell">Geliefert</th>
                    <th className="px-4 py-2.5 text-right font-medium">Einzelpreis</th>
                    <th className="px-4 py-2.5 text-right font-medium">Netto</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {o.items.map((i) => (
                    <tr key={i.id}>
                      <td className="px-4 py-3">
                        <span className="block font-medium">{i.name}</span>
                        <span className="text-xs text-muted-foreground tabular">
                          {i.sku} · {i.vatRate} % USt. {i.priceSource !== "list" && `· ${PRICE_SOURCE[i.priceSource] ?? i.priceSource}`}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right tabular">{number(i.quantity)}</td>
                      <td className="hidden px-4 py-3 text-right tabular sm:table-cell">
                        {i.shippedQuantity >= i.quantity ? (
                          <span className="text-success">vollständig</span>
                        ) : i.shippedQuantity > 0 ? (
                          <span className="text-warning">{number(i.shippedQuantity)}</span>
                        ) : (
                          <span className="text-muted-foreground">–</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right"><Money cents={i.unitPriceCents} /></td>
                      <td className="px-4 py-3 text-right"><Money cents={i.lineNetCents} /></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t text-sm">
                  <tr>
                    <td colSpan={4} className="px-4 pt-3 text-right text-muted-foreground">Netto</td>
                    <td className="px-4 pt-3 text-right"><Money cents={o.netCents} /></td>
                  </tr>
                  {o.vatBreakdown.map((b) => (
                    <tr key={b.rate}>
                      <td colSpan={4} className="px-4 text-right text-muted-foreground">USt. {b.rate} %</td>
                      <td className="px-4 text-right"><Money cents={b.vatCents} /></td>
                    </tr>
                  ))}
                  <tr>
                    <td colSpan={4} className="px-4 pt-1 pb-4 text-right font-semibold">Gesamt brutto</td>
                    <td className="px-4 pt-1 pb-4 text-right"><Money cents={o.grossCents} strong /></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </Panel>

          {o.shipments.length > 0 && (
            <Panel title="Lieferungen">
              <ul className="space-y-3">
                {o.shipments.map((s) => (
                  <li key={s.id} className="flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-3">
                      <span className="grid size-9 place-items-center rounded-lg bg-info-soft text-info">
                        <PackageCheck className="size-4" aria-hidden />
                      </span>
                      <div className="text-sm">
                        <p className="font-medium tabular">{s.shipmentNumber}</p>
                        <p className="text-muted-foreground">
                          {s.carrier}
                          {s.trackingNumber && <> · <span className="tabular">{s.trackingNumber}</span></>} · versandt {fmtDate(s.shippedAt)}
                          {s.deliveredAt && ` · zugestellt ${fmtDate(s.deliveredAt)}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge map={SHIPMENT_STATUS} value={s.status} />
                      <Button asChild variant="ghost" size="sm">
                        <a href={fileUrl(`/shipments/${s.id}/delivery-note.pdf`)} target="_blank" rel="noreferrer">
                          <FileText /> Lieferschein
                        </a>
                      </Button>
                      {mode === "staff" && s.status === "shipped" && (
                        <Button variant="outline" size="sm" onClick={() => delivered.mutate(s.id)} disabled={delivered.isPending}>
                          Zugestellt
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {o.invoices.length > 0 && (
            <Panel title="Rechnungen">
              <ul className="divide-y">
                {o.invoices.map((i) => (
                  <li key={i.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                    <div className="text-sm">
                      {mode === "field" ? (
                        <span className="font-medium tabular">{i.invoiceNumber}</span>
                      ) : (
                        <Link href={`${mode === "customer" ? "/portal" : "/intern"}/rechnungen/${i.id}`} className="font-medium tabular hover:text-primary">
                          {i.invoiceNumber}
                        </Link>
                      )}
                      <p className="text-muted-foreground">
                        {fmtDate(i.issueDate)} · fällig {fmtDate(i.dueDate)} · {money(i.grossCents)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge map={INVOICE_STATUS} value={i.status} />
                      <Button asChild variant="ghost" size="sm">
                        <a href={fileUrl(`/invoices/${i.id}/pdf`)} target="_blank" rel="noreferrer">
                          <FileText /> PDF
                        </a>
                      </Button>
                      <Button asChild variant="ghost" size="sm">
                        <a href={fileUrl(`/invoices/${i.id}/xrechnung`)} download>
                          <FileCode2 /> XRechnung
                        </a>
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>

        <div className="space-y-6">
          <Panel title="Details">
            <KeyValues
              className="sm:grid-cols-1"
              items={[
                ...(mode !== "customer" && o.company ? ([["Kunde", <Link key="c" href={`/${mode === "field" ? "aussendienst" : "intern"}/kunden/${o.companyId}`} className="text-primary hover:underline">{o.company.name} ({o.company.customerNumber})</Link>]] as [React.ReactNode, React.ReactNode][]) : []),
                ["Bestellt von", o.placedBy?.name],
                ["Ihre Referenz", o.customerReference],
                ["Kostenstelle", o.costCenter ? `${o.costCenter.code} · ${o.costCenter.name}` : null],
                ["Wunschtermin", o.requestedDeliveryDate ? fmtDate(o.requestedDeliveryDate) : "schnellstmöglich"],
                ["Zahlungsart", o.paymentMethod === "invoice" ? "Rechnung" : "Vorkasse"],
                ...(o.erpReference ? ([["ERP-Auftrag", <span key="e" className="tabular">{o.erpReference}</span>]] as [React.ReactNode, React.ReactNode][]) : []),
                ["AGB akzeptiert", fmtDateTime(o.agbAcceptedAt)],
              ]}
            />
            {o.note && <p className="mt-4 rounded-xl bg-muted/60 p-3 text-sm">{o.note}</p>}
          </Panel>
          <Panel title="Adressen">
            <div className="space-y-4">
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground uppercase">Lieferung</p>
                <AddressBlock a={o.shippingAddress} />
              </div>
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground uppercase">Rechnung</p>
                <AddressBlock a={o.billingAddress} />
              </div>
            </div>
          </Panel>
          <Panel title="Verlauf">
            <ol className="relative space-y-4 border-l pl-5">
              {o.history.map((h, idx) => (
                <li key={h.id} className="relative">
                  <span className="absolute top-0.5 -left-[27px] grid size-4 place-items-center rounded-full bg-card">
                    {idx === o.history.length - 1 ? <CircleDot className="size-4 text-primary" aria-hidden /> : <span className="size-2 rounded-full bg-border" aria-hidden />}
                  </span>
                  <p className="text-sm font-medium">{ORDER_STATUS[h.toStatus]?.label ?? h.toStatus}</p>
                  <p className="text-xs text-muted-foreground">
                    {fmtDateTime(h.createdAt)}
                    {h.actorName && ` · ${h.actorName}`}
                  </p>
                  {h.comment && <p className="mt-0.5 text-sm text-foreground/80">{h.comment}</p>}
                </li>
              ))}
            </ol>
            {o.approval && o.approval.status !== "pending" && (
              <p className="mt-4 flex items-center gap-2 text-sm">
                <StatusBadge map={APPROVAL_STATUS} value={o.approval.status} />
                {o.approval.comment && <span className="text-muted-foreground">„{o.approval.comment}“</span>}
              </p>
            )}
          </Panel>
          {mode === "customer" && o.status !== "cancelled" && o.status !== "rejected" && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <RotateCcw className="size-3.5" aria-hidden /> Fragen zur Bestellung? Innendienst: service@nordgross.example
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
