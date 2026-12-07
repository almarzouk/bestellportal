"use client";

import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { BarChart } from "@/components/app/bar-chart";
import { DataTable, FilterSelect, Toolbar, useListParams } from "@/components/app/data-table";
import { Money, PageHeader, Panel } from "@/components/app/page";
import { QueryView } from "@/components/app/states";
import { UrlTabs, useTab } from "@/components/app/url-tabs";
import { Button } from "@/components/ui/button";
import { api, fileUrl } from "@/lib/api";
import { fmtDate, fmtMonth, money, number, percent, relative } from "@/lib/format";

interface Month {
  month: string;
  netCents: number;
  repNetCents: number;
  orders: number;
}
interface ByCustomer {
  companyId: string;
  customerNumber: string;
  name: string;
  orders: number;
  netCents: number;
  avgOrderCents: number;
  lastOrderAt: string | null;
}
interface ByProduct {
  sku: string;
  name: string;
  quantity: number;
  netCents: number;
  customers: number;
}
interface RepPerf {
  id: string;
  name: string;
  customers: number;
  netCents: number;
  repOrders: number;
  visits: number;
}
interface Abandoned {
  cartId: string;
  updatedAt: string;
  reminderSentAt: string | null;
  companyName: string;
  userName: string;
  email: string;
  items: number;
  valueCents: number;
}

function Months({ months }: { months: number }) {
  const q = useQuery({ queryKey: ["reports", "months", months], queryFn: () => api<Month[]>("/reports/sales-by-month", { query: { months } }) });
  return (
    <QueryView query={q}>
      {(m) => {
        const total = m.reduce((s, x) => s + x.netCents, 0);
        const rep = m.reduce((s, x) => s + x.repNetCents, 0);
        return (
          <div className="space-y-6">
            <Panel title={`Umsatz netto: ${money(total)}`} description={`${number(m.reduce((s, x) => s + x.orders, 0))} Bestellungen · Anteil Außendienst ${total ? percent(rep / total) : "–"}`}>
              <BarChart
                title="Umsatz netto je Monat"
                valueLabel="Umsatz netto"
                partLabel="davon Außendienst"
                format={(v) => money(Math.round(v * 100))}
                height={240}
                data={m.map((p) => ({ label: fmtMonth(p.month), short: fmtMonth(p.month).slice(0, 3), value: p.netCents / 100, part: p.repNetCents / 100, detail: `${number(p.orders)} Bestellungen` }))}
              />
            </Panel>
            <DataTable
              caption="Umsatz je Monat"
              dense
              rows={[...m].reverse()}
              rowKey={(x) => x.month}
              columns={[
                { key: "m", header: "Monat", primary: true, cell: (x) => fmtMonth(x.month) },
                { key: "o", header: "Bestellungen", align: "right", cell: (x) => number(x.orders) },
                { key: "avg", header: "Ø Auftrag", align: "right", cell: (x) => money(x.orders ? Math.round(x.netCents / x.orders) : 0) },
                { key: "rep", header: "Außendienst", align: "right", cell: (x) => money(x.repNetCents) },
                { key: "net", header: "Umsatz netto", align: "right", cell: (x) => <Money cents={x.netCents} strong /> },
              ]}
            />
          </div>
        );
      }}
    </QueryView>
  );
}

function Customers({ months }: { months: number }) {
  const q = useQuery({ queryKey: ["reports", "customers", months], queryFn: () => api<ByCustomer[]>("/reports/sales-by-customer", { query: { months, limit: 25 } }) });
  return (
    <QueryView query={q}>
      {(rows) => (
        <DataTable
          caption="Umsatz je Kunde"
          rows={rows}
          rowKey={(r) => r.companyId}
          href={(r) => `/intern/kunden/${r.companyId}`}
          columns={[
            { key: "name", header: "Kunde", primary: true, cell: (r) => <span className="block max-w-72 truncate">{r.name}</span> },
            { key: "nr", header: "Nr.", hideOnMobile: true, cell: (r) => <span className="tabular">{r.customerNumber}</span> },
            { key: "o", header: "Bestellungen", align: "right", cell: (r) => number(r.orders) },
            { key: "avg", header: "Ø Auftrag", align: "right", hideOnMobile: true, cell: (r) => money(r.avgOrderCents) },
            { key: "last", header: "Letzte", hideOnMobile: true, cell: (r) => fmtDate(r.lastOrderAt) },
            { key: "net", header: "Umsatz netto", align: "right", cell: (r) => <Money cents={r.netCents} strong /> },
          ]}
        />
      )}
    </QueryView>
  );
}

function Products({ months }: { months: number }) {
  const q = useQuery({ queryKey: ["reports", "products", months], queryFn: () => api<ByProduct[]>("/reports/sales-by-product", { query: { months, limit: 25 } }) });
  return (
    <QueryView query={q}>
      {(rows) => (
        <DataTable
          caption="Umsatz je Artikel"
          rows={rows}
          rowKey={(r) => r.sku}
          columns={[
            {
              key: "name",
              header: "Artikel",
              primary: true,
              cell: (r) => (
                <span className="block max-w-80">
                  <span className="block truncate font-medium">{r.name}</span>
                  <span className="text-xs text-muted-foreground tabular">{r.sku}</span>
                </span>
              ),
            },
            { key: "q", header: "Menge", align: "right", cell: (r) => number(r.quantity) },
            { key: "c", header: "Kunden", align: "right", cell: (r) => number(r.customers) },
            { key: "net", header: "Umsatz netto", align: "right", cell: (r) => <Money cents={r.netCents} strong /> },
          ]}
        />
      )}
    </QueryView>
  );
}

function Reps({ months }: { months: number }) {
  const q = useQuery({ queryKey: ["reports", "reps", months], queryFn: () => api<RepPerf[]>("/reports/rep-performance", { query: { months } }) });
  return (
    <QueryView query={q}>
      {(rows) => (
        <DataTable
          caption="Außendienst"
          rows={rows}
          rowKey={(r) => r.id}
          columns={[
            { key: "name", header: "Mitarbeiter/in", primary: true, cell: (r) => <span className="font-medium">{r.name}</span> },
            { key: "c", header: "Kunden", align: "right", cell: (r) => number(r.customers) },
            { key: "o", header: "Eigene Erfassungen", align: "right", cell: (r) => number(r.repOrders) },
            { key: "v", header: "Besuche", align: "right", cell: (r) => number(r.visits) },
            { key: "net", header: "Umsatz der Kunden", align: "right", cell: (r) => <Money cents={r.netCents} strong /> },
          ]}
        />
      )}
    </QueryView>
  );
}

function AbandonedCarts() {
  const q = useQuery({ queryKey: ["reports", "abandoned"], queryFn: () => api<Abandoned[]>("/reports/abandoned-carts") });
  return (
    <QueryView query={q}>
      {(rows) => (
        <>
          <p className="mb-4 text-sm text-muted-foreground">
            Warenkörbe, die seit mehr als zwei Tagen unverändert sind. Kunden erhalten automatisch eine Erinnerung; offene Summe {money(rows.reduce((s, r) => s + r.valueCents, 0))}.
          </p>
          <DataTable
            caption="Verlassene Warenkörbe"
            rows={rows}
            rowKey={(r) => r.cartId}
            columns={[
              { key: "co", header: "Kunde", primary: true, cell: (r) => <span className="block max-w-64 truncate">{r.companyName}</span> },
              {
                key: "user",
                header: "Person",
                hideOnMobile: true,
                cell: (r) => (
                  <span>
                    {r.userName}
                    <a href={`mailto:${r.email}`} className="block text-xs text-muted-foreground hover:underline">
                      {r.email}
                    </a>
                  </span>
                ),
              },
              { key: "upd", header: "Zuletzt geändert", cell: (r) => relative(r.updatedAt) },
              { key: "rem", header: "Erinnerung", hideOnMobile: true, cell: (r) => (r.reminderSentAt ? fmtDate(r.reminderSentAt) : "–") },
              { key: "items", header: "Pos.", align: "right", cell: (r) => r.items },
              { key: "val", header: "Wert netto", align: "right", cell: (r) => <Money cents={r.valueCents} strong /> },
            ]}
          />
        </>
      )}
    </QueryView>
  );
}

function Inner() {
  const tab = useTab(["umsatz", "kunden", "artikel", "aussendienst", "warenkoerbe"]);
  const params = useListParams({ monate: "12" });
  const months = Number(params.get("monate")) || 12;
  return (
    <>
      <UrlTabs
        current={tab}
        tabs={[
          { value: "umsatz", label: "Umsatz" },
          { value: "kunden", label: "Top-Kunden" },
          { value: "artikel", label: "Top-Artikel" },
          { value: "aussendienst", label: "Außendienst" },
          { value: "warenkoerbe", label: "Verlassene Warenkörbe" },
        ]}
      />
      {tab !== "warenkoerbe" && (
        <Toolbar>
          <FilterSelect
            label="Zeitraum"
            emptyLabel="Zeitraum wählen"
            value={String(months)}
            onChange={(monate) => params.set({ monate })}
            options={[
              { value: "3", label: "Letzte 3 Monate" },
              { value: "6", label: "Letzte 6 Monate" },
              { value: "12", label: "Letzte 12 Monate" },
              { value: "24", label: "Letzte 24 Monate" },
            ]}
          />
        </Toolbar>
      )}
      {tab === "umsatz" && <Months months={months} />}
      {tab === "kunden" && <Customers months={months} />}
      {tab === "artikel" && <Products months={months} />}
      {tab === "aussendienst" && <Reps months={months} />}
      {tab === "warenkoerbe" && <AbandonedCarts />}
    </>
  );
}

export default function ReportsPage() {
  return (
    <>
      <PageHeader
        title="Berichte"
        description="Umsatz, Kunden, Artikel und Außendienst. Alle Werte netto."
        actions={
          <Button asChild variant="outline">
            <a href={fileUrl("/reports/export/orders.csv")} download>
              <Download /> Bestellungen als CSV
            </a>
          </Button>
        }
      />
      <Suspense>
        <Inner />
      </Suspense>
      <p className="mt-6 text-xs text-muted-foreground">
        Der CSV-Export ist für Excel vorbereitet (Semikolon, UTF-8). Für Einzelauswertungen je Kunde öffnen Sie die <Link href="/intern/kunden" className="underline">Kundenakte</Link>.
      </p>
    </>
  );
}
