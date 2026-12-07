"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/app/page";
import { ReturnForm } from "@/components/returns/returns";

function Inner() {
  const sp = useSearchParams();
  return <ReturnForm orderId={sp.get("bestellung") ?? ""} />;
}

export default function NewReturnPage() {
  return (
    <>
      <PageHeader title="Reklamation melden" back={{ href: "/portal/retouren", label: "Reklamationen" }} />
      <Suspense>
        <Inner />
      </Suspense>
    </>
  );
}
