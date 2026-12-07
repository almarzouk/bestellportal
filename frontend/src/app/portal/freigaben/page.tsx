"use client";

import { useQuery } from "@tanstack/react-query";
import { Check, ClipboardCheck, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ActionDialog, useAction } from "@/components/app/form";
import { Money, PageHeader, StatusBadge } from "@/components/app/page";
import { EmptyState, QueryView } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { APPROVAL_STATUS } from "@/lib/labels";
import { qk } from "@/lib/queries";
import { useSession } from "@/lib/session";

interface Approval {
  id: string;
  status: string;
  reasons: string[];
  createdAt: string;
  decidedAt: string | null;
  comment: string | null;
  orderId: string;
  orderNumber: string;
  netCents: number;
  customerReference: string | null;
  requestedBy: string;
  requestedById: string;
  ruleName: string | null;
}

function Row({ a }: { a: Approval }) {
  const me = useSession();
  const own = a.requestedById === me.userId;
  const inv = [["approval-requests"], ["orders"], qk.credit];
  const approve = useAction((comment: string) => api(`/approval-requests/${a.id}/approve`, { method: "POST", body: { comment: comment || undefined } }), { success: "Bestellung freigegeben", invalidate: inv });
  const reject = useAction((comment: string) => api(`/approval-requests/${a.id}/reject`, { method: "POST", body: { comment } }), { success: "Bestellung abgelehnt", invalidate: inv });
  return (
    <li className="rounded-2xl border bg-card p-5 shadow-[var(--shadow-card)]">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/portal/bestellungen/${a.orderId}`} className="font-semibold tabular hover:text-primary">
              {a.orderNumber}
            </Link>
            <StatusBadge map={APPROVAL_STATUS} value={a.status} />
          </div>
          <p className="text-sm text-muted-foreground">
            {a.requestedBy} · {fmtDateTime(a.createdAt)}
            {a.customerReference && ` · Ref. ${a.customerReference}`}
          </p>
          <ul className="mt-2 space-y-0.5 text-sm">
            {a.reasons.map((r) => (
              <li key={r} className="text-warning">• {r}</li>
            ))}
          </ul>
          {a.comment && <p className="text-sm text-muted-foreground">Kommentar: „{a.comment}“</p>}
        </div>
        <div className="flex shrink-0 flex-col items-start gap-3 sm:items-end">
          <Money cents={a.netCents} strong className="text-lg" />
          {a.status === "pending" &&
            (own ? (
              <p className="max-w-52 text-xs text-muted-foreground sm:text-right">Eigene Bestellungen kann eine andere Person freigeben.</p>
            ) : (
              <div className="flex gap-2">
                <ActionDialog
                  trigger={
                    <Button variant="outline" size="sm" className="text-destructive">
                      <X /> Ablehnen
                    </Button>
                  }
                  title={`${a.orderNumber} ablehnen?`}
                  description="Reservierte Ware und Kreditrahmen werden freigegeben. Die bestellende Person wird benachrichtigt."
                  confirmLabel="Ablehnen"
                  destructive
                  reason={{ label: "Begründung", required: true }}
                  pending={reject.isPending}
                  onConfirm={(c) => reject.mutateAsync(c)}
                />
                <ActionDialog
                  trigger={
                    <Button size="sm">
                      <Check /> Freigeben
                    </Button>
                  }
                  title={`${a.orderNumber} freigeben?`}
                  description="Die Bestellung geht danach an Nordgroß."
                  confirmLabel="Freigeben"
                  reason={{ label: "Kommentar (optional)" }}
                  pending={approve.isPending}
                  onConfirm={(c) => approve.mutateAsync(c)}
                />
              </div>
            ))}
        </div>
      </div>
    </li>
  );
}

export default function ApprovalsPage() {
  const [status, setStatus] = useState("pending");
  const q = useQuery({ queryKey: ["approval-requests", status], queryFn: () => api<Approval[]>("/approval-requests", { query: { status: status || undefined } }) });
  return (
    <>
      <PageHeader title="Freigaben" description="Bestellungen über Limit, Budget oder Regelgrenze warten hier auf Ihre Entscheidung." />
      <Tabs value={status} onValueChange={setStatus} className="mb-4">
        <TabsList>
          <TabsTrigger value="pending">Offen</TabsTrigger>
          <TabsTrigger value="approved">Freigegeben</TabsTrigger>
          <TabsTrigger value="rejected">Abgelehnt</TabsTrigger>
        </TabsList>
      </Tabs>
      <QueryView query={q} empty={<EmptyState icon={ClipboardCheck} title={status === "pending" ? "Keine offenen Freigaben" : "Keine Einträge"} hint="Neue Anfragen erscheinen hier und als Benachrichtigung." />}>
        {(list) => (
          <ul className="space-y-3">
            {list.map((a) => (
              <Row key={a.id} a={a} />
            ))}
          </ul>
        )}
      </QueryView>
    </>
  );
}
