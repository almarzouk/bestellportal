"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Banknote, Building2, CalendarClock, ClipboardPen, FileSignature, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { PageHeader, Panel, Stat } from "@/components/app/page";
import { QueryView } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { fmtDate, money, number } from "@/lib/format";
import { useSession } from "@/lib/session";

interface RepDashboard {
  customers: number;
  revenueMonthCents: number;
  ordersMonth: number;
  repOrdersMonth: number;
  followUps: { id: string; subject: string; followUpDate: string; companyId: string; companyName: string }[];
  openQuotes: { id: string; quoteNumber: string; netCents: number; validUntil: string; companyName: string }[];
}

function dueTone(date: string) {
  const d = new Date(date).getTime() - Date.now();
  if (d < 0) return "text-destructive";
  if (d < 3 * 86_400_000) return "text-warning";
  return "text-muted-foreground";
}

export default function FieldDashboard() {
  const me = useSession();
  const q = useQuery({ queryKey: ["rep-dashboard"], queryFn: () => api<RepDashboard>("/rep/dashboard") });
  return (
    <>
      <PageHeader
        title={`Hallo ${me.firstName}`}
        description="Ihr Gebiet auf einen Blick: Umsatz, Wiedervorlagen und offene Angebote."
        actions={
          <Button asChild>
            <Link href="/aussendienst/bestellen">
              <ClipboardPen /> Bestellung erfassen
            </Link>
          </Button>
        }
      />
      <QueryView query={q}>
        {(d) => (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Meine Kunden" value={number(d.customers)} icon={Building2} tone="info" href="/aussendienst/kunden" />
              <Stat label="Umsatz diesen Monat" value={money(d.revenueMonthCents)} icon={Banknote} tone="success" hint="netto, alle Kanäle" />
              <Stat label="Bestellungen diesen Monat" value={number(d.ordersMonth)} icon={ShoppingBag} tone="primary" href="/aussendienst/bestellungen" />
              <Stat label="Davon von mir erfasst" value={number(d.repOrdersMonth)} icon={ClipboardPen} tone="warning" hint={d.ordersMonth ? `${Math.round((d.repOrdersMonth / d.ordersMonth) * 100)} % Anteil` : undefined} />
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              <Panel title="Wiedervorlagen" description="Fällig in den nächsten 14 Tagen oder überfällig" bodyClassName="p-0">
                {d.followUps.length === 0 ? (
                  <p className="p-5 text-sm text-muted-foreground">Keine Wiedervorlagen. Neue legen Sie im Besuchsbericht an.</p>
                ) : (
                  <ul className="divide-y">
                    {d.followUps.map((f) => (
                      <li key={f.id}>
                        <Link href={`/aussendienst/kunden/${f.companyId}`} className="flex items-center gap-3 px-5 py-3 hover:bg-muted/50">
                          <CalendarClock className={`size-4 shrink-0 ${dueTone(f.followUpDate)}`} aria-hidden />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{f.companyName}</span>
                            <span className="block truncate text-xs text-muted-foreground">{f.subject}</span>
                          </span>
                          <span className={`text-xs whitespace-nowrap tabular ${dueTone(f.followUpDate)}`}>{fmtDate(f.followUpDate)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
              <Panel
                title="Offene Angebote"
                description="Beim nächsten Besuch nachfassen"
                bodyClassName="p-0"
                actions={
                  <Button asChild variant="ghost" size="sm">
                    <Link href="/aussendienst/angebote?tab=angebote">
                      Alle <ArrowRight />
                    </Link>
                  </Button>
                }
              >
                {d.openQuotes.length === 0 ? (
                  <p className="p-5 text-sm text-muted-foreground">Keine offenen Angebote.</p>
                ) : (
                  <ul className="divide-y">
                    {d.openQuotes.map((x) => (
                      <li key={x.id}>
                        <Link href={`/aussendienst/angebote/${x.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-muted/50">
                          <FileSignature className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{x.companyName}</span>
                            <span className="block text-xs text-muted-foreground tabular">
                              {x.quoteNumber} · gültig bis {fmtDate(x.validUntil)}
                            </span>
                          </span>
                          <span className="text-sm font-medium tabular">{money(x.netCents)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>
          </div>
        )}
      </QueryView>
    </>
  );
}
