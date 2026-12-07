"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { PageHeader } from "@/components/app/page";
import { EmptyState, ErrorState, LoadingState } from "@/components/app/states";
import { CheckoutForm, OrderPlaced, type OrderResult } from "@/components/shop/checkout-form";
import { api } from "@/lib/api";
import { useCart, useCredit } from "@/lib/queries";
import type { Address, CostCenter } from "@/lib/types";

export default function CheckoutPage() {
  const cart = useCart();
  const credit = useCredit();
  const addresses = useQuery({ queryKey: ["company", "addresses"], queryFn: () => api<Address[]>("/company/addresses") });
  const costCenters = useQuery({ queryKey: ["company", "cost-centers"], queryFn: () => api<CostCenter[]>("/company/cost-centers") });
  const all = [cart, addresses, costCenters];
  const [placed, setPlaced] = useState<OrderResult | null>(null);
  if (placed) {
    return (
      <>
        <PageHeader title="Kasse" />
        <OrderPlaced result={placed} orderHref={(id) => `/portal/bestellungen/${id}`} continueHref="/portal/katalog" />
      </>
    );
  }
  return (
    <>
      <PageHeader title="Kasse" back={{ href: "/portal/warenkorb", label: "Zurück zum Warenkorb" }} />
      {all.some((q) => q.isPending) ? (
        <LoadingState />
      ) : all.find((q) => q.isError) ? (
        <ErrorState error={all.find((q) => q.isError)!.error} />
      ) : cart.data!.items.length === 0 ? (
        <EmptyState title="Der Warenkorb ist leer" hint="Legen Sie zuerst Artikel in den Warenkorb." />
      ) : (
        <CheckoutForm
          cart={cart.data!}
          addresses={addresses.data!}
          costCenters={costCenters.data!}
          credit={credit.data}
          onPlaced={setPlaced}
        />
      )}
    </>
  );
}
