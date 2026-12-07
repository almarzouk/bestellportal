"use client";

import { Suspense } from "react";
import { PageHeader } from "@/components/app/page";
import { CustomerList } from "@/components/customers/customers";

export default function CustomersPage() {
  return (
    <>
      <PageHeader title="Kunden" description="Geschäftskunden mit Konditionen, Kreditrahmen und zugeordnetem Außendienst. Neue Registrierungen haben den Status „Prüfung ausstehend“." />
      <Suspense>
        <CustomerList area="intern" />
      </Suspense>
    </>
  );
}
