"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronRight, FileText, Truck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Panel } from "@/components/app/page";
import { ErrorState, LoadingState } from "@/components/app/states";
import { AddToCart } from "@/components/shop/add-to-cart";
import { PriceTag, StockInfo } from "@/components/shop/price";
import { api } from "@/lib/api";
import { money, number, packLabel } from "@/lib/format";
import type { ProductDetail } from "@/lib/types";
import { cn } from "@/lib/utils";

export function ProductView({ slug, base, canOrder = true }: { slug: string; base: string; canOrder?: boolean }) {
  const q = useQuery({ queryKey: ["catalog", "product", slug], queryFn: () => api<ProductDetail>(`/catalog/products/${slug}`) });
  const [selected, setSelected] = useState(0);
  if (q.isPending) return <LoadingState rows={6} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const p = q.data;
  const v = p.variants[selected] ?? p.variants[0];
  const image = p.media.find((m) => m.kind === "image");
  const datasheet = p.media.find((m) => m.kind === "datasheet");
  // Nur Staffeln zeigen, die günstiger sind als der aktuelle Preis (Aktion/Vertrag kann besser sein)
  const tiers = v?.price ? v.price.tiers.filter((t) => t.priceCents < v.price!.unitPriceCents) : [];
  const nextTier = v?.price?.nextTier && v.price.nextTier.priceCents < v.price.unitPriceCents ? v.price.nextTier : null;

  return (
    <div className="space-y-8">
      <nav aria-label="Brotkrumen" className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
        <Link href={base} className="hover:text-foreground">Katalog</Link>
        {p.breadcrumb.map((b) => (
          <span key={b.id} className="flex items-center gap-1">
            <ChevronRight className="size-3.5" aria-hidden />
            <Link href={`${base}?kategorie=${b.slug}`} className="hover:text-foreground">{b.name}</Link>
          </span>
        ))}
        {p.breadcrumb.at(-1)?.id !== p.category.id && (
          <>
            <ChevronRight className="size-3.5" aria-hidden />
            <Link href={`${base}?kategorie=${p.category.slug}`} className="hover:text-foreground">{p.category.name}</Link>
          </>
        )}
      </nav>

      <div className="grid gap-8 lg:grid-cols-2">
        <div className="self-start overflow-hidden rounded-2xl border bg-muted">
          {image && (
            // eslint-disable-next-line @next/next/no-img-element -- lokale SVG-Illustration
            <img src={image.url} alt={image.alt ?? p.name} className="aspect-[4/3] w-full object-cover" />
          )}
        </div>
        <div className="space-y-5">
          <div>
            <p className="text-sm text-muted-foreground">{p.brand}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-balance sm:text-3xl">{p.name}</h1>
            <p className="mt-1 text-sm text-muted-foreground tabular">
              Art.-Nr. {v?.sku}
              {v?.ean && ` · EAN ${v.ean}`}
            </p>
          </div>
          {p.variants.length > 1 && (
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Variante</legend>
              <div className="flex flex-wrap gap-2">
                {p.variants.map((x, i) => (
                  <button
                    type="button"
                    key={x.id}
                    onClick={() => setSelected(i)}
                    aria-pressed={i === selected}
                    className={cn("rounded-xl border px-3 py-2 text-sm", i === selected ? "border-primary bg-primary-soft font-medium text-primary" : "hover:bg-accent")}
                  >
                    {x.name}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          {v && (
            <div className="space-y-4 rounded-2xl border bg-card p-5 shadow-[var(--shadow-card)]">
              <PriceTag price={v.price} unit={v.baseUnit} size="lg" />
              <StockInfo available={v.stock?.available ?? 0} restockDate={v.stock?.restockDate} unit={v.baseUnit} />
              {tiers.length > 0 && (
                <div>
                  <p className="mb-1.5 text-sm font-medium">Staffelpreise</p>
                  <ul className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
                    {tiers.map((t) => (
                      <li key={t.minQuantity} className="rounded-xl bg-muted px-3 py-2">
                        <span className="block text-xs text-muted-foreground">ab {number(t.minQuantity)} {v.baseUnit}</span>
                        <span className="font-medium tabular">{money(t.priceCents)}</span>
                      </li>
                    ))}
                  </ul>
                  {nextTier && (
                    <p className="mt-2 text-xs text-info">
                      Tipp: Ab {number(nextTier.minQuantity)} {v.baseUnit} zahlen Sie {money(nextTier.priceCents)} je {v.baseUnit}.
                    </p>
                  )}
                </div>
              )}
              {canOrder && (
                <AddToCart
                  key={v.id}
                  variantId={v.id}
                  per={v.packaging?.quantityPerUnit ?? 1}
                  min={v.packaging?.minOrderQuantity ?? 1}
                  unitName={v.packaging?.unitName}
                  baseUnit={v.baseUnit}
                />
              )}
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <Truck className="size-4" aria-hidden /> Lieferung frei Haus ab 250 € netto, Bestellungen bis 14 Uhr am nächsten Werktag.
              </p>
            </div>
          )}
          {p.description && <p className="leading-relaxed text-foreground/90">{p.description}</p>}
          {datasheet && (
            <a href={datasheet.url} className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline" target="_blank" rel="noreferrer">
              <FileText className="size-4" aria-hidden /> {datasheet.alt ?? "Datenblatt"} (PDF)
            </a>
          )}
        </div>
      </div>

      {v && v.attributes.length > 0 && (
        <Panel title="Technische Daten">
          <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
            {[...v.attributes, { code: "_unit", name: "Verkaufseinheit", value: packLabel(v.packaging?.unitName, v.packaging?.quantityPerUnit, v.baseUnit), unit: null }, { code: "_vat", name: "Umsatzsteuer", value: `${p.vatRate} %`, unit: null }].map((a) => (
              <div key={a.code} className="flex justify-between gap-4 border-b py-2 last:border-0">
                <dt className="text-muted-foreground">{a.name}</dt>
                <dd className="text-right font-medium">{a.value}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      )}

      {p.related.length > 0 && (
        <Panel title="Passend dazu" description="Alternativen und Zubehör">
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {p.related.map((r) => (
              <li key={r.id}>
                <Link href={`${base}/${r.slug}`} className="block rounded-xl border p-3 text-sm hover:border-primary/40 hover:bg-accent">
                  <span className="text-xs text-muted-foreground">{r.type === "alternative" ? "Alternative" : "Zubehör"}</span>
                  <span className="mt-0.5 block font-medium">{r.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

