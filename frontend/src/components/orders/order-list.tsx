"use client";

import { useQuery } from "@tanstack/react-query";
import { PackageOpen } from "lucide-react";
import { DataTable, FilterSelect, Pagination, SearchBox, Toolbar, useListParams } from "@/components/app/data-table";
import { Money, StatusBadge } from "@/components/app/page";
import { EmptyState, QueryView } from "@/components/app/states";
import { api, type Paged } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { ORDER_STATUS } from "@/lib/labels";
import type { OrderListItem } from "@/lib/types";

export function OrderList({ base, showCompany, fixed }: { base: string; showCompany?: boolean; fixed?: Record<string, string> }) {
  const params = useListParams();
  const query = { page: params.page, pageSize: 20, q: params.get("q"), status: params.get("status"), mine: params.get("mine") === "1" ? true : undefined, ...fixed };
  const orders = useQuery({ queryKey: ["orders", query], queryFn: () => api<Paged<OrderListItem>>("/orders", { query }), placeholderData: (p) => p });
  return (
    <>
      <Toolbar>
        <SearchBox value={params.get("q")} onChange={(q) => params.set({ q })} placeholder="Bestellnr., Referenz oder Kunde" />
        <FilterSelect
          label="Status"
          value={params.get("status")}
          onChange={(status) => params.set({ status })}
          options={Object.entries(ORDER_STATUS).map(([value, s]) => ({ value, label: s.label }))}
        />
        {!showCompany && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={params.get("mine") === "1"} onChange={(e) => params.set({ mine: e.target.checked ? "1" : null })} />
            Nur meine Bestellungen
          </label>
        )}
      </Toolbar>
      <QueryView query={orders} empty={<EmptyState icon={PackageOpen} title="Keine Bestellungen gefunden" hint="Passen Sie Suche oder Filter an." />}>
        {(d) => (
          <>
            <DataTable
              caption="Bestellungen"
              rows={d.items}
              rowKey={(o) => o.id}
              href={(o) => `${base}/${o.id}`}
              columns={[
                { key: "nr", header: "Bestellung", primary: true, cell: (o) => <span className="tabular">{o.orderNumber}</span> },
                { key: "date", header: "Datum", cell: (o) => fmtDate(o.createdAt) },
                ...(showCompany ? [{ key: "company", header: "Kunde", cell: (o: OrderListItem) => <span className="block max-w-56 truncate">{o.companyName}</span> }] : []),
                { key: "ref", header: "Referenz", hideOnMobile: true, className: showCompany ? "hidden 2xl:table-cell" : undefined, cell: (o) => o.customerReference ?? <span className="text-muted-foreground">–</span> },
                { key: "by", header: "Bestellt von", hideOnMobile: true, className: showCompany ? "hidden xl:table-cell" : undefined, cell: (o) => (o.byRep ? `${o.placedBy} (Außendienst)` : o.placedBy) },
                { key: "status", header: "Status", cell: (o) => <StatusBadge map={ORDER_STATUS} value={o.status} /> },
                { key: "pos", header: "Pos.", align: "right", hideOnMobile: true, cell: (o) => o.itemCount },
                { key: "net", header: "Netto", align: "right", cell: (o) => <Money cents={o.netCents} /> },
              ]}
            />
            <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={(page) => params.set({ page }, false)} />
          </>
        )}
      </QueryView>
    </>
  );
}
