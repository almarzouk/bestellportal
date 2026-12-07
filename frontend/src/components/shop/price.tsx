import { Tag } from "lucide-react";
import { money } from "@/lib/format";
import type { Price } from "@/lib/types";
import { cn } from "@/lib/utils";

const sourceTone: Record<Price["source"], string> = {
  contract: "bg-info-soft text-info",
  customer: "bg-primary-soft text-primary",
  tier: "bg-secondary text-muted-foreground",
  list: "bg-secondary text-muted-foreground",
  promotion: "bg-promo-soft text-promo",
};

export function PriceTag({
  price,
  unit,
  size = "md",
  from,
}: {
  price: Pick<Price, "unitPriceCents" | "basePriceCents" | "source" | "label"> | null;
  unit?: string;
  size?: "sm" | "md" | "lg";
  from?: boolean;
}) {
  if (!price) return <span className="text-sm text-muted-foreground">Preis auf Anfrage</span>;
  const reduced = price.basePriceCents > price.unitPriceCents;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className={cn("font-semibold tracking-tight tabular", size === "lg" ? "text-3xl" : size === "md" ? "text-lg" : "text-base", price.source === "promotion" && "text-promo")}>
          {from && <span className="mr-1 text-sm font-normal text-muted-foreground">ab</span>}
          {money(price.unitPriceCents)}
        </span>
        {reduced && <span className="text-sm text-muted-foreground line-through tabular">{money(price.basePriceCents)}</span>}
        {unit && <span className="text-xs text-muted-foreground">netto / {unit}</span>}
      </div>
      {price.source !== "list" && (
        <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium", sourceTone[price.source])}>
          <Tag className="size-3" aria-hidden />
          {price.label}
        </span>
      )}
    </div>
  );
}

export function StockInfo({ available, restockDate, unit }: { available: number; restockDate?: string | null; unit?: string }) {
  if (available > 0)
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-success">
        <span className="size-2 rounded-full bg-success" aria-hidden />
        Auf Lager{available < 50 ? `, nur noch ${available} ${unit ?? ""}` : ""}
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-warning">
      <span className="size-2 rounded-full bg-warning" aria-hidden />
      {restockDate ? `Wieder verfügbar ab ${new Date(restockDate + "T12:00:00Z").toLocaleDateString("de-DE")}` : "Derzeit nicht auf Lager – Rückstand möglich"}
    </span>
  );
}
