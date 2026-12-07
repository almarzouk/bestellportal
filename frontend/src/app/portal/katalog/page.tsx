"use client";

import { useQuery } from "@tanstack/react-query";
import { PackageSearch, SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { FilterSelect, Pagination, SearchBox, useListParams } from "@/components/app/data-table";
import { PageHeader } from "@/components/app/page";
import { EmptyState, ErrorState } from "@/components/app/states";
import { ProductCard } from "@/components/shop/product-card";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type Paged } from "@/lib/api";
import { number } from "@/lib/format";
import type { Category, ProductListItem } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Facets {
  brands: { value: string; count: number }[];
  attributes: { code: string; name: string; unit: string | null; values: { value: string; count: number }[] }[];
}

function Filters({ params }: { params: ReturnType<typeof useListParams> }) {
  const cats = useQuery({ queryKey: ["catalog", "categories"], queryFn: () => api<Category[]>("/catalog/categories"), staleTime: 300_000 });
  const category = params.get("kategorie");
  const facets = useQuery({
    queryKey: ["catalog", "facets", category],
    queryFn: () => api<Facets>("/catalog/facets", { query: { category } }),
    staleTime: 300_000,
  });
  const brands = params.get("marke").split(",").filter(Boolean);
  const attrs = params.get("attr").split(",").filter(Boolean);
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]).join(",");
  return (
    <div className="space-y-6 text-sm">
      <section aria-labelledby="f-cat">
        <h2 id="f-cat" className="mb-2 font-semibold">Kategorien</h2>
        {cats.isPending ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <ul className="space-y-0.5">
            <li>
              <button type="button" onClick={() => params.set({ kategorie: null, attr: null })} className={cn("w-full rounded-lg px-2 py-1.5 text-left hover:bg-accent", !category && "bg-primary-soft font-medium text-primary")}>
                Alle Kategorien
              </button>
            </li>
            {cats.data?.map((g) => {
              const open = category === g.slug || g.children?.some((c) => c.slug === category);
              return (
                <li key={g.id}>
                  <button type="button" onClick={() => params.set({ kategorie: g.slug, attr: null })} className={cn("flex w-full justify-between rounded-lg px-2 py-1.5 text-left hover:bg-accent", category === g.slug && "bg-primary-soft font-medium text-primary")}>
                    <span>{g.name}</span>
                    <span className="text-xs text-muted-foreground tabular">{g.productCount}</span>
                  </button>
                  {open && (
                    <ul className="mt-0.5 ml-3 space-y-0.5 border-l pl-2">
                      {g.children?.map((c) => (
                        <li key={c.id}>
                          <button type="button" onClick={() => params.set({ kategorie: c.slug, attr: null })} className={cn("flex w-full justify-between rounded-lg px-2 py-1 text-left hover:bg-accent", category === c.slug && "font-medium text-primary")}>
                            <span>{c.name}</span>
                            <span className="text-xs text-muted-foreground tabular">{c.productCount}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section aria-labelledby="f-stock">
        <h2 id="f-stock" className="mb-2 font-semibold">Verfügbarkeit</h2>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={params.get("lager") === "1"} onChange={(e) => params.set({ lager: e.target.checked ? "1" : null })} />
          Nur sofort lieferbar
        </label>
      </section>
      {facets.data && facets.data.brands.length > 0 && (
        <section aria-labelledby="f-brand">
          <h2 id="f-brand" className="mb-2 font-semibold">Marken</h2>
          <ul className="max-h-56 space-y-1 overflow-y-auto pr-1 scrollbar-thin">
            {facets.data.brands.map((b) => (
              <li key={b.value}>
                <label className="flex items-center gap-2">
                  <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={brands.includes(b.value)} onChange={() => params.set({ marke: toggle(brands, b.value) })} />
                  <span className="flex-1">{b.value}</span>
                  <span className="text-xs text-muted-foreground tabular">{b.count}</span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      )}
      {facets.data?.attributes
        .filter((a) => a.values.length > 1)
        .slice(0, 4)
        .map((a) => (
          <section key={a.code} aria-labelledby={`f-${a.code}`}>
            <h2 id={`f-${a.code}`} className="mb-2 font-semibold">{a.name}</h2>
            <div className="flex flex-wrap gap-1.5">
              {a.values.slice(0, 14).map((v) => {
                const key = `${a.code}:${v.value}`;
                const on = attrs.includes(key);
                return (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={on}
                    onClick={() => params.set({ attr: toggle(attrs, key) })}
                    className={cn("rounded-full border px-2.5 py-1 text-xs", on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}
                  >
                    {v.value}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
    </div>
  );
}

function Catalog() {
  const params = useListParams();
  const query = {
    page: params.page,
    pageSize: 24,
    q: params.get("q"),
    category: params.get("kategorie"),
    brand: params.get("marke"),
    attr: params.get("attr"),
    inStock: params.get("lager") === "1" ? true : undefined,
    sort: params.get("sort") || "name",
  };
  const products = useQuery({ queryKey: ["catalog", "products", query], queryFn: () => api<Paged<ProductListItem>>("/catalog/products", { query }), placeholderData: (p) => p });
  const active = [params.get("q"), params.get("kategorie"), params.get("marke"), params.get("attr"), params.get("lager")].some(Boolean);

  return (
    <>
      <PageHeader
        title={params.get("q") ? `Suche: „${params.get("q")}“` : "Katalog"}
        description="Ihre persönlichen Nettopreise inklusive Vertrags-, Kunden- und Staffelpreisen."
      />
      <div className="grid gap-8 lg:grid-cols-[240px_1fr]">
        <aside className="hidden lg:block" aria-label="Filter">
          <Filters params={params} />
        </aside>
        <div className="min-w-0">
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
            <SearchBox value={params.get("q")} onChange={(q) => params.set({ q })} placeholder="Im Katalog suchen" />
            <Sheet>
              <SheetTrigger asChild>
                <Button variant="outline" className="lg:hidden">
                  <SlidersHorizontal /> Filter
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-80 overflow-y-auto">
                <SheetHeader>
                  <SheetTitle>Filter</SheetTitle>
                </SheetHeader>
                <div className="px-4 pb-6">
                  <Filters params={params} />
                </div>
              </SheetContent>
            </Sheet>
            <div className="flex items-center gap-2 sm:ml-auto">
              {active && (
                <Button variant="ghost" size="sm" onClick={() => params.set({ q: null, kategorie: null, marke: null, attr: null, lager: null })}>
                  <X /> Filter zurücksetzen
                </Button>
              )}
              <FilterSelect
                label="Sortierung"
                emptyLabel="Name A–Z"
                value={params.get("sort")}
                onChange={(sort) => params.set({ sort })}
                options={[
                  { value: "-name", label: "Name Z–A" },
                  { value: "newest", label: "Neuheiten zuerst" },
                ]}
              />
            </div>
          </div>
          {products.isPending ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" role="status" aria-label="Wird geladen">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-96 rounded-2xl" />
              ))}
            </div>
          ) : products.isError ? (
            <ErrorState error={products.error} onRetry={() => products.refetch()} />
          ) : products.data.items.length === 0 ? (
            <EmptyState
              icon={PackageSearch}
              title="Keine Artikel gefunden"
              hint="Versuchen Sie einen anderen Suchbegriff oder entfernen Sie Filter. Größere Mengen oder Sonderartikel können Sie auch anfragen."
              action={
                <Button asChild variant="outline">
                  <Link href="/portal/angebote/neu">Angebot anfragen</Link>
                </Button>
              }
            />
          ) : (
            <>
              <p className="mb-3 text-sm text-muted-foreground">{number(products.data.total)} Artikel</p>
              <div className={cn("grid gap-4 sm:grid-cols-2 xl:grid-cols-3", products.isFetching && "opacity-70")}>
                {products.data.items.map((p) => (
                  <ProductCard key={p.id} p={p} />
                ))}
              </div>
              <Pagination page={products.data.page} totalPages={products.data.totalPages} total={products.data.total} onPage={(page) => params.set({ page }, false)} />
            </>
          )}
        </div>
      </div>
    </>
  );
}

export default function CatalogPage() {
  return (
    <Suspense>
      <Catalog />
    </Suspense>
  );
}
