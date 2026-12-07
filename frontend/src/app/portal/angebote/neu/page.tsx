"use client";

import { PageHeader } from "@/components/app/page";
import { QuoteRequestForm } from "@/components/quotes/quotes";

export default function NewQuoteRequestPage() {
  return (
    <>
      <PageHeader title="Angebot anfragen" back={{ href: "/portal/angebote", label: "Angebote" }} description="Für Großmengen, Veranstaltungen oder Rahmenvereinbarungen erstellen wir Ihnen ein individuelles Angebot." />
      <QuoteRequestForm />
    </>
  );
}
