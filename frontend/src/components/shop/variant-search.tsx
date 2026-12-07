"use client";

import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface VariantHit {
  id: string;
  sku: string;
  name: string;
  productName: string;
  productSlug: string;
  baseUnit: string;
  minOrderQuantity: number | null;
  quantityPerUnit: number | null;
  unitName: string | null;
  unitPriceCents: number | null;
}

/** Artikelsuche mit Tastaturbedienung (Combobox) */
export function VariantSearch({
  onSelect,
  companyId,
  placeholder = "Artikel oder Artikelnummer suchen",
  autoFocus,
}: {
  onSelect: (v: VariantHit) => void;
  companyId?: string;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  useEffect(() => {
    const t = setTimeout(() => setDebounced(term.trim()), 200);
    return () => clearTimeout(t);
  }, [term]);
  const hits = useQuery({
    queryKey: ["variants", debounced, companyId],
    queryFn: () => api<VariantHit[]>("/catalog/variants", { query: { q: debounced, limit: 8, companyId } }),
    enabled: debounced.length >= 2,
  });
  const list = hits.data ?? [];
  const choose = (v: VariantHit) => {
    onSelect(v);
    setTerm("");
    setOpen(false);
  };
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input
        role="combobox"
        aria-expanded={open && list.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label={placeholder}
        autoFocus={autoFocus}
        value={term}
        placeholder={placeholder}
        className="pl-9"
        onChange={(e) => {
          setTerm(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(list.length - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === "Enter" && list[active]) {
            e.preventDefault();
            choose(list[active]);
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      {open && debounced.length >= 2 && (
        <ul id={listId} role="listbox" className="absolute z-20 mt-1 max-h-80 w-full overflow-y-auto rounded-xl border bg-popover p-1 shadow-[var(--shadow-pop)] scrollbar-thin">
          {hits.isPending && <li className="px-3 py-2 text-sm text-muted-foreground">Suche …</li>}
          {!hits.isPending && list.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">Keine Treffer</li>}
          {list.map((v, i) => (
            <li
              key={v.id}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(v);
              }}
              onMouseEnter={() => setActive(i)}
              className={cn("flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm", i === active && "bg-accent")}
            >
              <span className="min-w-0">
                <span className="block truncate font-medium">{v.productName}</span>
                <span className="block truncate text-xs text-muted-foreground tabular">
                  {v.sku} · {v.name}
                </span>
              </span>
              <span className="shrink-0 text-xs tabular">{money(v.unitPriceCents)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
