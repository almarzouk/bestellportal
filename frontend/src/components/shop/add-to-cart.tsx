"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Minus, Plus, ShoppingCart } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { toastError } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { number, packLabel } from "@/lib/format";
import { qk } from "@/lib/queries";
import type { Cart } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Menge in Basiseinheiten, Schritte in Verpackungseinheiten */
export function QuantityStepper({
  value,
  onChange,
  step,
  min,
  label,
  className,
}: {
  value: number;
  onChange: (v: number) => void;
  step: number;
  min: number;
  label: string;
  className?: string;
}) {
  return (
    <div className={cn("flex h-10 items-center rounded-xl border border-input bg-card", className)}>
      <button type="button" className="grid h-full w-9 place-items-center rounded-l-xl hover:bg-accent disabled:opacity-40" onClick={() => onChange(Math.max(min, value - step))} disabled={value <= min} aria-label={`${label} verringern`}>
        <Minus className="size-4" aria-hidden />
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        step={step}
        value={value}
        onChange={(e) => onChange(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
        className="h-full w-16 min-w-0 border-x border-input bg-transparent text-center text-sm tabular [appearance:textfield] focus:outline-none [&::-webkit-inner-spin-button]:appearance-none"
        aria-label={label}
      />
      <button type="button" className="grid h-full w-9 place-items-center rounded-r-xl hover:bg-accent" onClick={() => onChange(value + step)} aria-label={`${label} erhöhen`}>
        <Plus className="size-4" aria-hidden />
      </button>
    </div>
  );
}

export function AddToCart({
  variantId,
  per = 1,
  min = 1,
  unitName,
  baseUnit,
  compact,
}: {
  variantId: string;
  per?: number;
  min?: number;
  unitName?: string | null;
  baseUnit: string;
  compact?: boolean;
}) {
  const start = Math.max(min, per);
  const [qty, setQty] = useState(start);
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const qc = useQueryClient();
  async function add() {
    setState("busy");
    try {
      const r = await api<{ result: { status: string; message?: string; quantity: number }; cart: Cart }>("/cart/items", {
        method: "POST",
        body: { variantId, quantity: qty },
      });
      qc.setQueryData(qk.cart, r.cart);
      if (r.result.status === "rounded") toast.info(r.result.message ?? "Menge auf volle Verpackungseinheit gerundet.");
      else toast.success("In den Warenkorb gelegt");
      setState("done");
      setTimeout(() => setState("idle"), 1500);
    } catch (e) {
      toastError(e);
      setState("idle");
    }
  }
  return (
    <div className="space-y-1.5">
      <div className="flex gap-2">
        <QuantityStepper value={qty} onChange={setQty} step={per} min={start} label="Menge" className={compact ? "flex-1" : undefined} />
        <Button onClick={add} disabled={state === "busy" || qty <= 0} className={compact ? "shrink-0 px-3" : "flex-1"} aria-label="In den Warenkorb">
          {state === "busy" ? <Loader2 className="animate-spin" aria-hidden /> : state === "done" ? <Check aria-hidden /> : <ShoppingCart aria-hidden />}
          {!compact && "In den Warenkorb"}
        </Button>
      </div>
      {per > 1 && (
        <p className="text-xs text-muted-foreground">
          {packLabel(unitName, per, baseUnit)}
          {min > per ? ` · Mindestmenge ${number(min)}` : ""}
        </p>
      )}
    </div>
  );
}
