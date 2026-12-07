"use client";

import { use } from "react";
import { CustomerDetailView } from "@/components/customers/customers";

export default function FieldCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <CustomerDetailView id={id} area="aussendienst" />;
}
