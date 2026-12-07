"use client";

import { use } from "react";
import { CustomerDetailView } from "@/components/customers/customers";

export default function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <CustomerDetailView id={id} area="intern" />;
}
