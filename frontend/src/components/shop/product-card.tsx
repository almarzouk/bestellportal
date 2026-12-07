import Link from "next/link";
import type { ProductListItem } from "@/lib/types";
import { AddToCart } from "./add-to-cart";
import { PriceTag, StockInfo } from "./price";

export function ProductCard({ p, base = "/portal/katalog", canOrder = true }: { p: ProductListItem; base?: string; canOrder?: boolean }) {
  const v = p.defaultVariant;
  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border bg-card shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-pop)]">
      <Link href={`${base}/${p.slug}`} tabIndex={-1} aria-hidden className="relative block aspect-[4/3] overflow-hidden bg-muted">
        {p.image && (
          // eslint-disable-next-line @next/next/no-img-element -- lokale SVG-Illustrationen
          <img src={p.image.url} alt="" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" loading="lazy" />
        )}
        {p.fromPrice?.source === "promotion" && (
          <span className="absolute top-3 left-3 rounded-full bg-promo px-2 py-0.5 text-[11px] font-semibold text-white">Aktion</span>
        )}
        {(p.fromPrice?.source === "contract" || p.fromPrice?.source === "customer") && (
          <span className="absolute top-3 left-3 rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-white">Ihr Preis</span>
        )}
      </Link>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">
            {p.brand} · {p.categoryName}
          </p>
          <h3 className="mt-0.5 line-clamp-2 font-medium leading-snug">
            <Link href={`${base}/${p.slug}`} className="hover:text-primary">
              {p.name}
            </Link>
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground tabular">
            {v?.sku}
            {p.variantCount > 1 && ` · ${p.variantCount} Varianten`}
          </p>
        </div>
        <div className="mt-auto space-y-3">
          <PriceTag price={p.fromPrice} unit={v?.baseUnit} from={p.variantCount > 1} size="sm" />
          <StockInfo available={p.available} unit={v?.baseUnit} />
          {canOrder && v && p.variantCount === 1 ? (
            <AddToCart variantId={v.id} per={v.quantityPerUnit ?? 1} min={v.minOrderQuantity ?? 1} unitName={v.unitName} baseUnit={v.baseUnit} compact />
          ) : (
            <Link href={`${base}/${p.slug}`} className="flex h-10 items-center justify-center rounded-xl border border-input text-sm font-medium hover:bg-accent">
              {p.variantCount > 1 ? "Variante wählen" : "Details ansehen"}
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}
