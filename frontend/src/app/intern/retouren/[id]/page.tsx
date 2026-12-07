"use client";

import { use } from "react";
import { ReturnDetailView } from "@/components/returns/returns";

export default function ReturnPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <ReturnDetailView id={id} area="intern" />;
}
