"use client";

import { Suspense } from "react";
import { PageHeader } from "@/components/app/page";
import { UrlTabs, useTab } from "@/components/app/url-tabs";
import { QuoteList, QuoteRequestList } from "@/components/quotes/quotes";

function Inner() {
  const tab = useTab(["anfragen", "angebote"]);
  return (
    <>
      <UrlTabs current={tab} tabs={[{ value: "anfragen", label: "Anfragen" }, { value: "angebote", label: "Angebote" }]} />
      {tab === "anfragen" ? <QuoteRequestList area="aussendienst" /> : <QuoteList area="aussendienst" />}
    </>
  );
}

export default function QuotesPage() {
  return (
    <>
      <PageHeader
        title="Angebote"
        description="Anfragen Ihrer Kunden beantworten und Angebote nachverfolgen."
        
      />
      <Suspense>
        <Inner />
      </Suspense>
    </>
  );
}
