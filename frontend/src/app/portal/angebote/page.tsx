"use client";

import { Suspense } from "react";
import { PageHeader } from "@/components/app/page";
import { UrlTabs, useTab } from "@/components/app/url-tabs";
import { NewQuoteRequestButton, QuoteList, QuoteRequestList } from "@/components/quotes/quotes";

function Inner() {
  const tab = useTab(["anfragen", "angebote"]);
  return (
    <>
      <UrlTabs current={tab} tabs={[{ value: "anfragen", label: "Anfragen" }, { value: "angebote", label: "Angebote" }]} />
      {tab === "anfragen" ? <QuoteRequestList area="portal" /> : <QuoteList area="portal" />}
    </>
  );
}

export default function QuotesPage() {
  return (
    <>
      <PageHeader
        title="Angebote"
        description="Individuelle Preise für Großmengen und Veranstaltungen anfragen und annehmen."
        actions={<NewQuoteRequestButton />}
      />
      <Suspense>
        <Inner />
      </Suspense>
    </>
  );
}
