"use client";

import { Suspense } from "react";
import { OnBehalfOrder } from "@/components/shop/on-behalf";

export default function OrderOnBehalfPage() {
  return (
    <Suspense>
      <OnBehalfOrder area="intern" />
    </Suspense>
  );
}
