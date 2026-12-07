"use client";

import { Suspense } from "react";
import { PageHeader } from "@/components/app/page";
import { OrderList } from "@/components/orders/order-list";

export default function FieldOrdersPage() {
  return (
    <>
      <PageHeader title="Bestellungen meiner Kunden" description="Alle Bestellungen Ihrer Kunden, ob im Portal, telefonisch oder von Ihnen erfasst." />
      <Suspense>
        <OrderList base="/aussendienst/bestellungen" showCompany />
      </Suspense>
    </>
  );
}
