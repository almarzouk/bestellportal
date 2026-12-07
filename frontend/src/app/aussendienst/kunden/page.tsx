"use client";

import { Suspense } from "react";
import { PageHeader } from "@/components/app/page";
import { CustomerList } from "@/components/customers/customers";

export default function FieldCustomersPage() {
  return (
    <>
      <PageHeader title="Meine Kunden" description="Ihnen zugeordnete Geschäftskunden mit Umsatz, Kreditrahmen und letzter Bestellung." />
      <Suspense>
        <CustomerList area="aussendienst" />
      </Suspense>
    </>
  );
}
