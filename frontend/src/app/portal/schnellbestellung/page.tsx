"use client";

import { PageHeader } from "@/components/app/page";
import { QuickOrder } from "@/components/shop/quick-order";

export default function QuickOrderPage() {
  return (
    <>
      <PageHeader title="Schnellbestellung" description="Bestellen per Artikelnummer, Copy & Paste oder CSV-Datei." />
      <QuickOrder cartHref="/portal/warenkorb" />
    </>
  );
}
