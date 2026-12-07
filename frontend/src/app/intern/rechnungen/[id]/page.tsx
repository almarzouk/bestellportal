"use client";

import { use } from "react";
import { InvoiceDetailView } from "@/components/finance/finance";

export default function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <InvoiceDetailView id={id} area="intern" />;
}
