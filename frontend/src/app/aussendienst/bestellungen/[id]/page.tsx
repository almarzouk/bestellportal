"use client";

import { use } from "react";
import { OrderDetailView } from "@/components/orders/order-detail";

export default function FieldOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <OrderDetailView id={id} mode="field" base="/aussendienst/bestellungen" />;
}
