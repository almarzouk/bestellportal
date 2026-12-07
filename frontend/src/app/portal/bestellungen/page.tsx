"use client";

import { Suspense } from "react";
import { PageHeader } from "@/components/app/page";
import { OrderList } from "@/components/orders/order-list";

export default function OrdersPage() {
  return (
    <>
      <PageHeader title="Bestellungen" description="Alle Bestellungen Ihres Unternehmens mit Status, Lieferungen und Rechnungen." />
      <Suspense>
        <OrderList base="/portal/bestellungen" />
      </Suspense>
    </>
  );
}
