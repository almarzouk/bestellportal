"use client";

import { useQuery } from "@tanstack/react-query";
import { Package } from "lucide-react";
import { Suspense } from "react";
import { DataTable, FilterSelect, Pagination, SearchBox, Toolbar, useListParams } from "@/components/app/data-table";
import { PageHeader, ToneBadge } from "@/components/app/page";
import { EmptyState, QueryView } from "@/components/app/states";
import { api, type Paged } from "@/lib/api";
import { money, number } from "@/lib/format";
import type { Category } from "@/lib/types";

interface AdminProduct {
  id: string;
  name: string;
  brand: string | null;
  isActive: boolean;
  categoryName: string;
  vatRate: number;
  image: { url: string; alt: string | null } | null;
  variantCount: number;
  defaultVariant: { sku: string; baseUnit: string } | null;
  fromPrice: { unitPriceCents: number; basePriceCents: number; label: string } | null;
  available: number;
}

function flatten(cats: Category[], depth = 0): { value: string; label: string }[] {
  return cats.flatMap((c) => [{ value: c.slug, label: `${"  ".repeat(depth)}${c.name}` }, ...flatten(c.children ?? [], depth + 1)]);
}

function Inner() {
  const params = useListParams();
  const cats = useQuery({ queryKey: ["categories"], queryFn: () => api<Category[]>("/catalog/categories") });
  const query = { page: params.page, pageSize: 25, q: params.get("q"), category: params.get("kategorie"), includeInactive: true };
  const q = useQuery({ queryKey: ["admin-products", query], queryFn: () => api<Paged<AdminProduct>>("/admin/catalog/products", { query }), placeholderData: (p) => p });
  return (
    <>
      <Toolbar>
        <SearchBox value={params.get("q")} onChange={(v) => params.set({ q: v })} placeholder="Name, Marke oder Artikelnummer" />
        <FilterSelect label="Kategorie" emptyLabel="Alle Kategorien" value={params.get("kategorie")} onChange={(kategorie) => params.set({ kategorie })} options={flatten(cats.data ?? [])} />
      </Toolbar>
      <QueryView query={q} empty={<EmptyState icon={Package} title="Keine Artikel gefunden" />}>
        {(d) => (
          <>
            <DataTable
              caption="Artikel"
              rows={d.items}
              rowKey={(p) => p.id}
              href={(p) => `/intern/katalog/${p.id}`}
              columns={[
                {
                  key: "name",
                  header: "Artikel",
                  primary: true,
                  cell: (p) => (
                    <span className="flex items-center gap-3">
                      {p.image && (
                        // eslint-disable-next-line @next/next/no-img-element -- lokale SVG-Illustration
                        <img src={p.image.url} alt="" className="size-10 shrink-0 rounded-lg bg-muted object-cover" />
                      )}
                      <span className="min-w-0">
                        <span className="block max-w-72 truncate">{p.name}</span>
                        <span className="block text-xs font-normal text-muted-foreground tabular">
                          {p.brand} · {p.defaultVariant?.sku}
                        </span>
                      </span>
                    </span>
                  ),
                },
                { key: "cat", header: "Kategorie", hideOnMobile: true, cell: (p) => p.categoryName },
                { key: "var", header: "Varianten", align: "right", hideOnMobile: true, cell: (p) => p.variantCount },
                { key: "stock", header: "Verfügbar", align: "right", cell: (p) => <span className={p.available === 0 ? "font-medium text-destructive" : "tabular"}>{number(p.available)}</span> },
                { key: "price", header: "Listenpreis ab", align: "right", cell: (p) => (p.fromPrice ? money(p.fromPrice.basePriceCents) : "–") },
                { key: "state", header: "Status", cell: (p) => (p.isActive ? <ToneBadge tone="success">aktiv</ToneBadge> : <ToneBadge tone="neutral">inaktiv</ToneBadge>) },
              ]}
            />
            <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={(page) => params.set({ page }, false)} />
          </>
        )}
      </QueryView>
    </>
  );
}

export default function CatalogAdminPage() {
  return (
    <>
      <PageHeader title="Katalog" description="Alle Artikel einschließlich inaktiver. Bestände kommen aus dem ERP und können hier korrigiert werden." />
      <Suspense>
        <Inner />
      </Suspense>
    </>
  );
}
