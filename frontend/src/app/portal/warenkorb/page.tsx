"use client";

import { PageHeader } from "@/components/app/page";
import { CartView } from "@/components/shop/cart-view";

export default function CartPage() {
  return (
    <>
      <PageHeader title="Warenkorb" description="Preise und Verfügbarkeit werden beim Absenden noch einmal geprüft." />
      <CartView base="/portal/katalog" checkoutHref="/portal/kasse" />
    </>
  );
}
