"use client";

import { useQuery } from "@tanstack/react-query";
import { CalendarClock, NotebookPen } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Pagination, useListParams } from "@/components/app/data-table";
import { PageHeader } from "@/components/app/page";
import { EmptyState, QueryView } from "@/components/app/states";
import type { Visit } from "@/components/customers/customers";
import { api, type Paged } from "@/lib/api";
import { fmtDate } from "@/lib/format";

function Inner() {
  const params = useListParams();
  const query = { page: params.page, pageSize: 20 };
  const q = useQuery({ queryKey: ["visits", query], queryFn: () => api<Paged<Visit>>("/rep/visit-notes", { query }), placeholderData: (p) => p });
  return (
    <QueryView query={q} empty={<EmptyState icon={NotebookPen} title="Noch keine Besuchsberichte" hint="Berichte legen Sie in der Kundenakte über „Besuch erfassen“ an." />}>
      {(d) => (
        <>
          <ol className="space-y-3">
            {d.items.map((v) => (
              <li key={v.id} className="rounded-2xl border bg-card p-4 shadow-[var(--shadow-card)]">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Link href={`/aussendienst/kunden/${v.companyId}`} className="font-medium hover:text-primary">
                    {v.companyName}
                  </Link>
                  <span className="text-xs text-muted-foreground tabular">{fmtDate(v.visitedAt)}</span>
                </div>
                <p className="mt-1 text-sm font-medium">{v.subject}</p>
                <p className="mt-1 line-clamp-3 text-sm whitespace-pre-line text-muted-foreground">{v.body}</p>
                {v.followUpDate && (
                  <p className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 text-xs">
                    <CalendarClock className="size-3.5" aria-hidden /> Wiedervorlage {fmtDate(v.followUpDate)}
                  </p>
                )}
              </li>
            ))}
          </ol>
          <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={(page) => params.set({ page }, false)} />
        </>
      )}
    </QueryView>
  );
}

export default function VisitsPage() {
  return (
    <>
      <PageHeader title="Besuchsberichte" description="Ihre Gesprächsnotizen und Wiedervorlagen, neueste zuerst." />
      <Suspense>
        <Inner />
      </Suspense>
    </>
  );
}
