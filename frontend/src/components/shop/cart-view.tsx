"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  BookmarkPlus,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { ActionDialog, toastError } from "@/components/app/form";
import { Money, Panel } from "@/components/app/page";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { money, number, packLabel } from "@/lib/format";
import { PRICE_SOURCE } from "@/lib/labels";
import { qk, useCart } from "@/lib/queries";
import type { Cart, CartItem } from "@/lib/types";
import { QuantityStepper } from "./add-to-cart";

function Line({ item, base }: { item: CartItem; base: string }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const per = item.packaging?.quantityPerUnit ?? 1;
  const min = Math.max(item.packaging?.minOrderQuantity ?? 1, per);
  async function update(quantity: number) {
    setBusy(true);
    try {
      const r = await api<{
        cart: Cart;
        result: { status: string; message?: string };
      }>(`/cart/items/${item.id}`, { method: "PATCH", body: { quantity } });
      qc.setQueryData(qk.cart, r.cart);
      if (r.result.status === "rounded" && r.result.message)
        toast.info(r.result.message);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    try {
      qc.setQueryData(
        qk.cart,
        await api<Cart>(`/cart/items/${item.id}`, { method: "DELETE" }),
      );
    } catch (e) {
      toastError(e);
      setBusy(false);
    }
  }
  return (
    <li className={busy ? "opacity-60" : undefined}>
      <div className="flex gap-4 py-4">
        <Link
          href={base ? `${base}/${item.productSlug}` : "#"}
          tabIndex={-1}
          aria-hidden
          className="hidden size-20 shrink-0 overflow-hidden rounded-xl bg-muted sm:block"
        >
          {item.image && (
            // eslint-disable-next-line @next/next/no-img-element -- lokale SVG
            <img src={item.image} alt="" className="size-full object-cover" />
          )}
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-col gap-1 sm:flex-row sm:justify-between">
            <div className="min-w-0">
              {base ? (
                <Link
                  href={`${base}/${item.productSlug}`}
                  className="font-medium hover:text-primary"
                >
                  {item.name}
                </Link>
              ) : (
                <span className="font-medium">{item.name}</span>
              )}
              <p className="text-xs text-muted-foreground tabular">
                {item.sku} ·{" "}
                {packLabel(item.packaging?.unitName, per, item.baseUnit)}
              </p>
            </div>
            <div className="text-left sm:text-right">
              <Money cents={item.lineNetCents} strong />
              <p className="text-xs text-muted-foreground">
                {money(item.unitPriceCents)} / {item.baseUnit}
                {item.priceSource && item.priceSource !== "list" && (
                  <span className="ml-1 text-primary">
                    · {item.priceLabel ?? PRICE_SOURCE[item.priceSource]}
                  </span>
                )}
              </p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <QuantityStepper
              value={item.quantity}
              step={per}
              min={min}
              label={`Menge ${item.name}`}
              onChange={(v) => v !== item.quantity && update(v)}
            />
            <Button
              variant="ghost"
              size="sm"
              onClick={remove}
              aria-label={`${item.name} entfernen`}
            >
              <Trash2 /> Entfernen
            </Button>
            {item.available < item.quantity && (
              <span className="text-xs text-warning">
                Nur {number(item.available)} sofort lieferbar – Rest folgt als
                Rückstand
              </span>
            )}
          </div>
          {item.nextTier && (
            <p className="mt-2 text-xs text-info">
              Ab {number(item.nextTier.minQuantity)} {item.baseUnit} gilt{" "}
              {money(item.nextTier.priceCents)} je {item.baseUnit}.
            </p>
          )}
          {item.warnings.map((w) => (
            <p
              key={w}
              className="mt-2 flex items-center gap-1.5 text-xs text-warning"
            >
              <AlertTriangle className="size-3.5" aria-hidden /> {w}
            </p>
          ))}
        </div>
      </div>
    </li>
  );
}

export function CartSummary({
  cart,
  children,
}: {
  cart: Cart;
  children?: React.ReactNode;
}) {
  return (
    <Panel title="Zusammenfassung" className="lg:sticky lg:top-36">
      <dl className="space-y-2 text-sm">
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Warenwert netto</dt>
          <dd>
            <Money cents={cart.netCents} />
          </dd>
        </div>
        {cart.breakdown.map((b) => (
          <div key={b.rate} className="flex justify-between">
            <dt className="text-muted-foreground">
              USt. {b.rate} % auf {money(b.netCents)}
            </dt>
            <dd>
              <Money cents={b.vatCents} />
            </dd>
          </div>
        ))}
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Versand</dt>
          <dd>
            {cart.netCents >= 25000 ? "frei Haus" : "9,90 € (ab 250 € frei)"}
          </dd>
        </div>
        <div className="flex justify-between border-t pt-3 text-base">
          <dt className="font-semibold">Gesamt brutto</dt>
          <dd>
            <Money cents={cart.grossCents} strong />
          </dd>
        </div>
      </dl>
      {children && <div className="mt-5 space-y-2">{children}</div>}
    </Panel>
  );
}

export function CartView({
  base,
  checkoutHref,
  title = "Warenkorb",
}: {
  base: string;
  checkoutHref: string;
  title?: string;
}) {
  const cart = useCart();
  const qc = useQueryClient();
  const [templateName, setTemplateName] = useState("");
  if (cart.isPending) return <LoadingState />;
  if (cart.isError)
    return <ErrorState error={cart.error} onRetry={() => cart.refetch()} />;
  const c = cart.data;
  if (c.items.length === 0)
    return (
      <EmptyState
        icon={ShoppingCart}
        title="Ihr Warenkorb ist leer"
        hint={
          base
            ? "Stöbern Sie im Katalog, nutzen Sie die Schnellbestellung per Artikelnummer oder laden Sie eine Bestellliste."
            : "Erfassen Sie Artikel per Suche oder Artikelnummer."
        }
        action={
          base ? (
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild>
                <Link href={base}>Zum Katalog</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/portal/schnellbestellung">Schnellbestellung</Link>
              </Button>
            </div>
          ) : undefined
        }
      />
    );
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <Panel
        title={`${title} (${c.itemCount} ${c.itemCount === 1 ? "Position" : "Positionen"})`}
        bodyClassName="py-0"
        actions={
          <ActionDialog
            trigger={
              <Button variant="ghost" size="sm">
                <Trash2 /> Leeren
              </Button>
            }
            title="Warenkorb leeren?"
            description="Alle Positionen werden entfernt."
            confirmLabel="Leeren"
            destructive
            onConfirm={async () => {
              try {
                await api("/cart", { method: "DELETE" });
                await qc.invalidateQueries({ queryKey: qk.cart });
              } catch (e) {
                toastError(e);
                throw e;
              }
            }}
          />
        }
      >
        <ul className="divide-y">
          {c.items.map((i) => (
            <Line key={i.id} item={i} base={base} />
          ))}
        </ul>
      </Panel>
      <div className="space-y-4">
        <CartSummary cart={c}>
          <Button asChild className="w-full" size="lg">
            <Link href={checkoutHref}>
              {base ? "Zur Kasse" : "Weiter zum Abschluss"} <ArrowRight />
            </Link>
          </Button>
        </CartSummary>
        {base && (
          <Panel
            title="Als Bestellliste speichern"
            description="Für wiederkehrende Bestellungen"
          >
            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (templateName.trim().length < 2) return;
                try {
                  await api("/order-templates", {
                    method: "POST",
                    body: { name: templateName.trim(), isShared: true },
                  });
                  toast.success("Bestellliste gespeichert");
                  setTemplateName("");
                  qc.invalidateQueries({ queryKey: ["order-templates"] });
                } catch (err) {
                  toastError(err);
                }
              }}
            >
              <Input
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder="z. B. Wochenbedarf Küche"
                aria-label="Name der Bestellliste"
              />
              <Button
                type="submit"
                variant="outline"
                aria-label="Bestellliste speichern"
              >
                <BookmarkPlus />
              </Button>
            </form>
          </Panel>
        )}
      </div>
    </div>
  );
}
