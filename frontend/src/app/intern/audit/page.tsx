"use client";

import { useQuery } from "@tanstack/react-query";
import { ScrollText } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { DataTable, FilterSelect, Pagination, SearchBox, Toolbar, useListParams } from "@/components/app/data-table";
import { PageHeader } from "@/components/app/page";
import { EmptyState, ForbiddenState, QueryView } from "@/components/app/states";
import { api, type Paged } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { hasRole, useSession } from "@/lib/session";

interface AuditEvent {
  id: string;
  actorLabel: string;
  companyId: string | null;
  companyName: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  details: Record<string, unknown>;
  ip: string | null;
  createdAt: string;
}

const ENTITY: Record<string, string> = {
  order: "Bestellung",
  company: "Kunde",
  user: "Benutzer",
  quote: "Angebot",
  return: "Retoure",
  invoice: "Rechnung",
  product: "Artikel",
  api_key: "API-Schlüssel",
  webhook: "Webhook",
};
const ACTIONS: { value: string; label: string }[] = [
  { value: "auth.", label: "Anmeldungen" },
  { value: "order.", label: "Bestellungen" },
  { value: "customer.", label: "Kundenpflege" },
  { value: "price.", label: "Preise" },
  { value: "stock.", label: "Bestände" },
  { value: "quote.", label: "Angebote" },
  { value: "return.", label: "Retouren" },
  { value: "user.", label: "Benutzer" },
  { value: "gdpr.", label: "Datenschutz" },
];

function link(e: AuditEvent): string | null {
  if (!e.entityId) return null;
  if (e.entityType === "order") return `/intern/bestellungen/${e.entityId}`;
  if (e.entityType === "company") return `/intern/kunden/${e.entityId}`;
  if (e.entityType === "quote") return `/intern/angebote/${e.entityId}`;
  if (e.entityType === "return") return `/intern/retouren/${e.entityId}`;
  if (e.entityType === "invoice") return `/intern/rechnungen/${e.entityId}`;
  return null;
}

function details(d: Record<string, unknown>): string {
  return Object.entries(d)
    .filter(([, v]) => v !== null && v !== undefined && typeof v !== "object")
    .slice(0, 4)
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(" · ");
}

function Inner() {
  const params = useListParams();
  const query = { page: params.page, pageSize: 50, q: params.get("q"), action: params.get("aktion"), entityType: params.get("objekt") };
  const q = useQuery({ queryKey: ["audit", query], queryFn: () => api<Paged<AuditEvent>>("/admin/audit", { query }), placeholderData: (p) => p });
  return (
    <>
      <Toolbar>
        <SearchBox value={params.get("q")} onChange={(v) => params.set({ q: v })} placeholder="Person oder Aktion" />
        <FilterSelect label="Bereich" value={params.get("aktion")} onChange={(aktion) => params.set({ aktion })} options={ACTIONS} />
        <FilterSelect label="Objekt" value={params.get("objekt")} onChange={(objekt) => params.set({ objekt })} options={Object.entries(ENTITY).map(([value, label]) => ({ value, label }))} />
      </Toolbar>
      <QueryView query={q} empty={<EmptyState icon={ScrollText} title="Keine Einträge" hint="Passen Sie die Filter an." />}>
        {(d) => (
          <>
            <DataTable
              caption="Prüfprotokoll"
              dense
              rows={d.items}
              rowKey={(e) => e.id}
              columns={[
                { key: "when", header: "Zeitpunkt", primary: true, cell: (e) => <span className="whitespace-nowrap tabular">{fmtDateTime(e.createdAt)}</span> },
                { key: "who", header: "Person", cell: (e) => <span className="block max-w-48 truncate">{e.actorLabel}</span> },
                { key: "action", header: "Aktion", cell: (e) => <span className="font-mono text-xs">{e.action}</span> },
                {
                  key: "obj",
                  header: "Objekt",
                  cell: (e) => {
                    const href = link(e);
                    const label = e.companyName ?? ENTITY[e.entityType] ?? e.entityType;
                    return href ? (
                      <Link href={href} className="block max-w-56 truncate text-primary hover:underline">
                        {label}
                      </Link>
                    ) : (
                      <span className="block max-w-56 truncate">{label}</span>
                    );
                  },
                },
                { key: "det", header: "Details", hideOnMobile: true, cell: (e) => <span className="block max-w-80 truncate text-xs text-muted-foreground">{details(e.details) || "–"}</span> },
                { key: "ip", header: "IP", hideOnMobile: true, cell: (e) => <span className="font-mono text-xs text-muted-foreground">{e.ip ?? "–"}</span> },
              ]}
            />
            <Pagination page={d.page} totalPages={d.totalPages} total={d.total} onPage={(page) => params.set({ page }, false)} />
          </>
        )}
      </QueryView>
    </>
  );
}

export default function AuditPage() {
  const me = useSession();
  if (!hasRole(me, "admin")) return <ForbiddenState hint="Das Prüfprotokoll sehen nur Admins." />;
  return (
    <>
      <PageHeader title="Prüfprotokoll" description="Wer hat wann was geändert. Einträge sind unveränderlich und werden 10 Jahre aufbewahrt (GoBD)." />
      <Suspense>
        <Inner />
      </Suspense>
    </>
  );
}
