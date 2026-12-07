"use client";

import { use } from "react";
import { QuoteDetailView } from "@/components/quotes/quotes";

export default function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <QuoteDetailView id={id} area="aussendienst" />;
}
