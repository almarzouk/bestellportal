"use client";

import { useQuery } from "@tanstack/react-query";
import { BadgeEuro, FileCode2, FileText, ReceiptText } from "lucide-react";
import Link from "next/link";
import { DataTable, FilterSelect, Pagination, SearchBox, Toolbar, useListParams } from "@/components/app/data-table";
import { ActionDialog, useAction } from "@/components/app/form";
import { AddressBlock, KeyValues, Money, PageHeader, Panel, StatusBadge, ToneBadge } from "@/components/app/page";
import { EmptyState, QueryView } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { api, fileUrl, type Paged } from "@/lib/api";
import { fmtDate, fmtDateTime, money, number } from "@/lib/format";
import { INVOICE_STATUS } from "@/lib/labels";

export type Area = "portal" | "intern";

export interface InvoiceListItem {
  id: string;
  invoiceNumber: string;
  status: string;
  issueDate: string;
  dueDate: string;
  netCents: number;
  grossCents: number;
  paidAt: string | null;
  orderId: string;
  orderNumber: string;
  companyName: string;
  isOverdue: boolean;
}

interface InvoiceDetail {
  id: string;
  invoiceNumber: string;
  companyId: string;
  orderId: string;
  status: string;
  issueDate: string;
  dueDate: string;
  netCents: number;
  vatCents: number;
  grossCents: number;
  paidAt: string | null;
  billingAddress: { recipient: string; street: string; postalCode: string; city: string; label?: string };
  items: { id: string; sku: string; name: string; quantity: number; unitPriceCents: number; vatRate: number; lineNetCents: number }[];
  order?: { orderNumber: string; customerReference: string | null } | null;
  company?: { name: string; customerNumber: string } | null;
  isOverdue: boolean;
}

interface CreditNoteItem {
  id: string;
  creditNoteNumber: string;
  issueDate: string;
  grossCents: number;
  netCents: number;
  returnRequestId: string;
  returnNumber: string;
  companyName: string;
}

const statusOf = (i: { status: string; isOverdue?: boolean }) => (i.status === "open" && i.isOverdue ? "overdue" : i.status);

export function InvoiceList({ area, companyId }: { area: Area; companyId?: string }) {
  const params = useListParams();
  const staff = area === "intern";
  const query = { page: params.page, pageSize: 20, q: params.get("q"), status: params.get("status"), companyId };
  const q = useQuery({ queryKey: ["invoices", query], queryFn: () => api<Paged<InvoiceListItem>>("/invoices", { query }), placeholderData: (p) => p });
  return (
    <>
      <Toolbar>
        <SearchBox value={params.get("q")} onChange={(v) => params.set({ q: v })} placeholder={staff ? "Rechnungsnr., Bestellung oder Kunde" : "Rechnungs- oder Bestellnummer"} />
        <FilterSelect label="Status" value={params.get("status")} onChange={(status) => params.set({ status })} options={Object.entries(INVOICE_STATUS).map(([value, s]) => ({ value, label: s.label }))} />
      </Toolbar>
      <QueryView query={q} empty={<EmptyState icon={ReceiptText} title="Keine Rechnungen gefunden" hint="Rechnungen entstehen automatisch mit jeder Lieferung." />}>
        {(d) => (
          <>
            <DataTable
              caption="Rechnungen"
              rows={d.items}
              rowKey={(i) => i.id}
              href={(i) => `/${area}/rechnungen/${i.id}`}
              columns={[
                { key: "nr", header: "Rechnung", primary: true, cell: (i) => <span className="tabular">{i.invoiceNumber}</span> },
                ...(staff ? [{ key: "co", header: "Kunde", cell: (i: InvoiceListItem) => <span className="block max-w-56 truncate">{i.companyName}</span> }] : []),
                { key: "order", header: "Bestellung", hideOnMobile: true, cell: (i) => <span className="tabular">{i.orderNumber}</span> },
                { key: "date", header: "Datum", cell: (i) => fmtDate(i.issueDate) },
                { key: "due", header: "Fällig", cell: (i) => <span className={statusOf(i) === "overdue" ? "font-medium text-destructive" : undefined}>{fmtDate(i.dueDate)}</span> },
                { key: "status", header: "Status", cell: (i) => <StatusBadge map={INVOICE_STATUS} value={statusOf(i)} /> },
                { key: "gross", header: "Brutto", align: "right", cell: (i) => <Money cents={i.grossCents} strong /> },
              ]}
            />
            <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={(page) => params.set({ page }, false)} />
          </>
        )}
      </QueryView>
    </>
  );
}

export function CreditNoteList({ area }: { area: Area }) {
  const params = useListParams();
  const query = { page: params.page, pageSize: 20, q: params.get("q") };
  const q = useQuery({ queryKey: ["credit-notes", query], queryFn: () => api<Paged<CreditNoteItem>>("/credit-notes", { query }), placeholderData: (p) => p });
  return (
    <QueryView query={q} empty={<EmptyState icon={BadgeEuro} title="Keine Gutschriften" hint="Gutschriften entstehen, wenn eine Reklamation anerkannt wird." />}>
      {(d) => (
        <>
          <DataTable
            caption="Gutschriften"
            rows={d.items}
            rowKey={(c) => c.id}
            columns={[
              { key: "nr", header: "Gutschrift", primary: true, cell: (c) => <span className="font-medium tabular">{c.creditNoteNumber}</span> },
              ...(area === "intern" ? [{ key: "co", header: "Kunde", cell: (c: CreditNoteItem) => <span className="block max-w-56 truncate">{c.companyName}</span> }] : []),
              {
                key: "ret",
                header: "Reklamation",
                cell: (c) => (
                  <Link href={`/${area}/retouren/${c.returnRequestId}`} className="text-primary tabular hover:underline">
                    {c.returnNumber}
                  </Link>
                ),
              },
              { key: "date", header: "Datum", cell: (c) => fmtDate(c.issueDate) },
              { key: "gross", header: "Betrag brutto", align: "right", cell: (c) => <Money cents={c.grossCents} strong /> },
              {
                key: "pdf",
                header: <span className="sr-only">PDF</span>,
                align: "right",
                cell: (c) => (
                  <Button asChild variant="ghost" size="sm">
                    <a href={fileUrl(`/credit-notes/${c.id}/pdf`)} target="_blank" rel="noreferrer" aria-label={`Gutschrift ${c.creditNoteNumber} als PDF`}>
                      <FileText /> PDF
                    </a>
                  </Button>
                ),
              },
            ]}
          />
          <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={(page) => params.set({ page }, false)} />
        </>
      )}
    </QueryView>
  );
}

export function InvoiceDetailView({ id, area }: { id: string; area: Area }) {
  const q = useQuery({ queryKey: ["invoice", id], queryFn: () => api<InvoiceDetail>(`/invoices/${id}`) });
  const markPaid = useAction((reference: string) => api(`/invoices/${id}/mark-paid`, { method: "POST", body: { reference } }), {
    success: "Zahlungseingang gebucht – Kreditrahmen freigegeben.",
    invalidate: [["invoice", id], ["invoices"]],
  });
  return (
    <QueryView query={q}>
      {(inv) => {
        const overdue = inv.isOverdue;
        const status = overdue ? "overdue" : inv.status;
        return (
          <>
            <PageHeader
              back={{ href: `/${area}/rechnungen`, label: "Alle Rechnungen" }}
              title={`Rechnung ${inv.invoiceNumber}`}
              meta={
                <>
                  <StatusBadge map={INVOICE_STATUS} value={status} />
                  <span className="text-sm text-muted-foreground">vom {fmtDate(inv.issueDate)}</span>
                </>
              }
              actions={
                <>
                  <Button asChild variant="outline">
                    <a href={fileUrl(`/invoices/${inv.id}/pdf`)} target="_blank" rel="noreferrer">
                      <FileText /> PDF
                    </a>
                  </Button>
                  <Button asChild variant="outline">
                    <a href={fileUrl(`/invoices/${inv.id}/xrechnung`)} download>
                      <FileCode2 /> XRechnung
                    </a>
                  </Button>
                  {area === "intern" && inv.status === "open" && (
                    <ActionDialog
                      trigger={
                        <Button>
                          <BadgeEuro /> Zahlung buchen
                        </Button>
                      }
                      title="Zahlungseingang buchen"
                      description={`${money(inv.grossCents)} für ${inv.invoiceNumber}. Der Kreditrahmen des Kunden wird um diesen Betrag entlastet.`}
                      confirmLabel="Zahlung buchen"
                      reason={{ label: "Referenz (z. B. Kontoauszug)", required: true, minLength: 2, placeholder: "Kontoauszug 12/2026, Pos. 4" }}
                      onConfirm={(r) => markPaid.mutateAsync(r)}
                      pending={markPaid.isPending}
                    />
                  )}
                </>
              }
            />
            {overdue && (
              <p role="status" className="mb-6 rounded-2xl border border-destructive/30 bg-destructive-soft px-4 py-3 text-sm text-destructive">
                Diese Rechnung ist seit dem {fmtDate(inv.dueDate)} fällig. {area === "portal" ? "Bitte überweisen Sie den Betrag unter Angabe der Rechnungsnummer." : "Der Kunde wurde per E-Mail erinnert."}
              </p>
            )}
            <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
              <Panel title="Positionen" bodyClassName="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <caption className="sr-only">Rechnungspositionen</caption>
                    <thead className="bg-muted/50 text-xs text-muted-foreground uppercase">
                      <tr>
                        <th scope="col" className="px-5 py-2.5 text-left font-medium">Artikel</th>
                        <th scope="col" className="px-3 py-2.5 text-right font-medium">Menge</th>
                        <th scope="col" className="px-3 py-2.5 text-right font-medium">Einzelpreis</th>
                        <th scope="col" className="px-5 py-2.5 text-right font-medium">Netto</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {inv.items.map((it) => (
                        <tr key={it.id}>
                          <td className="px-5 py-3">
                            <span className="block font-medium">{it.name}</span>
                            <span className="text-xs text-muted-foreground tabular">
                              {it.sku} · {it.vatRate} % USt.
                            </span>
                          </td>
                          <td className="px-3 py-3 text-right tabular">{number(it.quantity)}</td>
                          <td className="px-3 py-3 text-right tabular">{money(it.unitPriceCents)}</td>
                          <td className="px-5 py-3 text-right font-medium tabular">{money(it.lineNetCents)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t text-sm">
                      <tr>
                        <td colSpan={3} className="px-3 pt-3 text-right text-muted-foreground">Netto</td>
                        <td className="px-5 pt-3 text-right tabular">{money(inv.netCents)}</td>
                      </tr>
                      <tr>
                        <td colSpan={3} className="px-3 text-right text-muted-foreground">USt.</td>
                        <td className="px-5 text-right tabular">{money(inv.vatCents)}</td>
                      </tr>
                      <tr>
                        <td colSpan={3} className="px-3 pb-4 text-right font-semibold">Rechnungsbetrag</td>
                        <td className="px-5 pb-4 text-right font-semibold tabular">{money(inv.grossCents)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </Panel>
              <div className="space-y-6">
                <Panel title="Details">
                  <KeyValues
                    items={[
                      ...(area === "intern" && inv.company
                        ? ([["Kunde", <Link key="c" href={`/intern/kunden/${inv.companyId}`} className="text-primary hover:underline">{inv.company.name} ({inv.company.customerNumber})</Link>]] as [React.ReactNode, React.ReactNode][])
                        : []),
                      ["Bestellung", <Link key="o" href={`/${area}/bestellungen/${inv.orderId}`} className="text-primary tabular hover:underline">{inv.order?.orderNumber ?? "anzeigen"}</Link>],
                      ...(inv.order?.customerReference ? ([["Ihre Referenz", inv.order.customerReference]] as [React.ReactNode, React.ReactNode][]) : []),
                      ["Rechnungsdatum", fmtDate(inv.issueDate)],
                      ["Fällig am", fmtDate(inv.dueDate)],
                      ["Bezahlt", inv.paidAt ? fmtDateTime(inv.paidAt) : <ToneBadge key="p" tone={overdue ? "danger" : "info"}>offen</ToneBadge>],
                    ]}
                  />
                </Panel>
                <Panel title="Rechnungsadresse">
                  <AddressBlock a={inv.billingAddress} />
                </Panel>
              </div>
            </div>
          </>
        );
      }}
    </QueryView>
  );
}
