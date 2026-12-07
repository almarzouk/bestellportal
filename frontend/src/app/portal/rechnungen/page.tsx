"use client";

import { Suspense } from "react";
import { PageHeader } from "@/components/app/page";
import { UrlTabs, useTab } from "@/components/app/url-tabs";
import { CreditNoteList, InvoiceList } from "@/components/finance/finance";

function Inner() {
  const tab = useTab(["rechnungen", "gutschriften"]);
  return (
    <>
      <UrlTabs current={tab} tabs={[{ value: "rechnungen", label: "Rechnungen" }, { value: "gutschriften", label: "Gutschriften" }]} />
      {tab === "rechnungen" ? <InvoiceList area="portal" /> : <CreditNoteList area="portal" />}
    </>
  );
}

export default function InvoicesPage() {
  return (
    <>
      <PageHeader title="Rechnungen" description="Alle Rechnungen und Gutschriften als PDF und E-Rechnung (XRechnung)." />
      <Suspense>
        <Inner />
      </Suspense>
    </>
  );
}
