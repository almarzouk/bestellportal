"use client";

import { Suspense } from "react";
import { OnBehalfOrder } from "@/components/shop/on-behalf";

export default function FieldOrderPage() {
  return (
    <Suspense>
      <OnBehalfOrder area="aussendienst" />
    </Suspense>
  );
}
