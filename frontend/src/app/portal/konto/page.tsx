"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CreditCard, ReceiptText, Wallet } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { DataTable, Pagination, useListParams } from "@/components/app/data-table";
import { PageHeader, Panel, ProgressBar, Stat } from "@/components/app/page";
import { EmptyState, QueryView } from "@/components/app/states";
import { api, type Paged } from "@/lib/api";
import { fmtDateTime, money, percent } from "@/lib/format";
import { CREDIT_TX } from "@/lib/labels";
import { useCredit } from "@/lib/queries";
import { cn } from "@/lib/utils";

interface Tx {
  id: string;
  type: string;
  amountCents: number;
  reference: string | null;
  createdAt: string;
}

function Transactions() {
  const params = useListParams();
  const query = { page: params.page, pageSize: 15 };
  const q = useQuery({ queryKey: ["credit-tx", query], queryFn: () => api<Paged<Tx>>("/credit-account/transactions", { query }), placeholderData: (p) => p });
  return (
    <QueryView query={q} empty={<EmptyState icon={Wallet} title="Noch keine Buchungen" />}>
      {(d) => (
        <>
          <DataTable
            caption="Buchungen auf dem Kreditkonto"
            rows={d.items}
            rowKey={(t) => t.id}
            dense
            columns={[
              { key: "date", header: "Datum", primary: true, cell: (t) => fmtDateTime(t.createdAt) },
              { key: "type", header: "Art", cell: (t) => CREDIT_TX[t.type] ?? t.type },
              { key: "ref", header: "Beleg", cell: (t) => <span className="tabular">{t.reference ?? "–"}</span> },
              {
                key: "amount",
                header: "Betrag",
                align: "right",
                cell: (t) => (
                  <span className={cn("font-medium tabular", t.amountCents < 0 ? "text-success" : "")}>
                    {t.amountCents > 0 ? "+" : "−"}
                    {money(Math.abs(t.amountCents))}
                  </span>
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

export default function AccountPage() {
  const credit = useCredit();
  return (
    <>
      <PageHeader title="Kreditkonto" description="Ihr Kreditrahmen, offene Posten und alle Buchungen. Zahlungen entlasten den Rahmen automatisch." />
      <QueryView query={credit}>
        {(c) => (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Kreditrahmen" value={money(c.limitCents)} icon={CreditCard} tone="primary" hint={c.paymentTerm?.label} />
              <Stat label="Verfügbar" value={money(c.availableCents)} icon={Wallet} tone="success" hint={`${percent(c.utilization)} ausgeschöpft`} />
              <Stat label="Offene Rechnungen" value={money(c.openInvoicesCents)} icon={ReceiptText} tone="info" hint={`${c.openInvoiceCount} Rechnungen`} href="/portal/rechnungen?status=open" />
              <Stat
                label="Überfällig"
                value={money(c.overdueCents)}
                icon={AlertTriangle}
                tone={c.overdueCents > 0 ? "danger" : "neutral"}
                hint={c.overdueInvoiceCount > 0 ? `${c.overdueInvoiceCount} Rechnungen – bitte begleichen` : "Alles im grünen Bereich"}
                href="/portal/rechnungen?status=overdue"
              />
            </div>
            <Panel>
              <ProgressBar
                value={c.utilization}
                tone={c.utilization > 0.9 ? "danger" : c.utilization > 0.75 ? "warning" : "primary"}
                label={`${money(c.usedCents)} von ${money(c.limitCents)} genutzt`}
              />
              <p className="mt-3 text-sm text-muted-foreground">
                Der Rahmen umfasst offene Bestellungen und unbezahlte Rechnungen. Reicht er nicht, können Sie eine Bestellung auf Vorkasse umstellen oder den{" "}
                <Link href="/portal/angebote/neu" className="text-primary underline">
                  Innendienst kontaktieren
                </Link>
                .
              </p>
            </Panel>
            <section aria-labelledby="tx-title">
              <h2 id="tx-title" className="mb-3 font-semibold">
                Buchungen
              </h2>
              <Suspense>
                <Transactions />
              </Suspense>
            </section>
          </div>
        )}
      </QueryView>
    </>
  );
}
