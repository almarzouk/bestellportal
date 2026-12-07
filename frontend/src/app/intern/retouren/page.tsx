"use client";

import { Suspense } from "react";
import { PageHeader } from "@/components/app/page";
import { ReturnList } from "@/components/returns/returns";

export default function ReturnsPage() {
  return (
    <>
      <PageHeader title="Reklamationen und Retouren" description="Reklamationen prüfen, gutschreiben oder ablehnen." />
      <Suspense>
        <ReturnList area="intern" />
      </Suspense>
    </>
  );
}
