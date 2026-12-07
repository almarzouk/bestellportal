"use client";

import { use } from "react";
import { QuoteRequestDetailView } from "@/components/quotes/quotes";

export default function QuoteRequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <QuoteRequestDetailView id={id} area="aussendienst" />;
}
