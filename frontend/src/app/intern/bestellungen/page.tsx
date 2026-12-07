"use client";

import { Download } from "lucide-react";
import { Suspense } from "react";
import { PageHeader } from "@/components/app/page";
import { OrderList } from "@/components/orders/order-list";
import { Button } from "@/components/ui/button";
import { fileUrl } from "@/lib/api";

export default function InternOrdersPage() {
  return (
    <>
      <PageHeader
        title="Bestellungen"
        description="Alle Bestellungen aller Kunden. Filtern Sie nach Status, um Kreditprüfungen und Vorkasse abzuarbeiten."
        actions={
          <Button asChild variant="outline">
            <a href={fileUrl("/reports/export/orders.csv")} download>
              <Download /> CSV-Export
            </a>
          </Button>
        }
      />
      <Suspense>
        <OrderList base="/intern/bestellungen" showCompany />
      </Suspense>
    </>
  );
}
