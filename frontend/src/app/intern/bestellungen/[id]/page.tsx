"use client";

import { use } from "react";
import { OrderDetailView } from "@/components/orders/order-detail";

export default function InternOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <OrderDetailView id={id} mode="staff" base="/intern/bestellungen" />;
}
