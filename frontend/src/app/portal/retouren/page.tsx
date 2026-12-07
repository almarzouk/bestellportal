"use client";

import { Suspense } from "react";
import { PageHeader } from "@/components/app/page";
import { ReturnList } from "@/components/returns/returns";

export default function ReturnsPage() {
  return (
    <>
      <PageHeader title="Reklamationen und Retouren" description="Beschädigte, falsche oder fehlerhafte Ware melden. Starten Sie eine Reklamation direkt aus der Bestellung." />
      <Suspense>
        <ReturnList area="portal" />
      </Suspense>
    </>
  );
}
