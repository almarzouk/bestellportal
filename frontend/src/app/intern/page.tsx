"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, Banknote, Building2, Clock, CreditCard, FileSignature, PackageX, RotateCcw, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { BarChart } from "@/components/app/bar-chart";
import { PageHeader, Panel, Stat } from "@/components/app/page";
import { QueryView } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { fmtDate, fmtMonth, money, number, percent } from "@/lib/format";
import { useSession } from "@/lib/session";

interface Dashboard {
  revenueMonthCents: number;
  revenuePrevMonthCents: number;
  ordersToday: number;
  openOrders: number;
  creditHold: number;
  awaitingPrepayment: number;
  avgOrderCents: number;
  pendingCustomers: number;
  openReturns: number;
  openQuoteRequests: number;
  overdueCents: number;
  openBackorders: number;
  daily: { day: string; netCents: number; orders: number }[];
}

interface Month {
  month: string;
  netCents: number;
  repNetCents: number;
  orders: number;
}

const euro = (v: number) => money(Math.round(v * 100));

export default function InternDashboard() {
  const me = useSession();
  const d = useQuery({ queryKey: ["reports", "dashboard"], queryFn: () => api<Dashboard>("/reports/dashboard") });
  const months = useQuery({ queryKey: ["reports", "months", 12], queryFn: () => api<Month[]>("/reports/sales-by-month", { query: { months: 12 } }) });
  return (
    <>
      <PageHeader
        title={`Guten Tag, ${me.firstName}`}
        description="Was heute im Innendienst ansteht."
        actions={
          <Button asChild variant="outline">
            <Link href="/intern/versand">
              Zum Auftragseingang <ArrowRight />
            </Link>
          </Button>
        }
      />
      <QueryView query={d}>
        {(x) => {
          const trend = x.revenuePrevMonthCents ? x.revenueMonthCents / x.revenuePrevMonthCents - 1 : null;
          return (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Stat label="Umsatz laufender Monat" value={money(x.revenueMonthCents)} icon={Banknote} tone="primary" hint={trend !== null ? `Vormonat gesamt ${money(x.revenuePrevMonthCents)}` : undefined} href="/intern/berichte" />
                <Stat label="Bestellungen heute" value={number(x.ordersToday)} icon={ShoppingBag} tone="info" hint={`Ø Auftrag ${money(x.avgOrderCents)}`} href="/intern/bestellungen" />
                <Stat label="Offene Aufträge" value={number(x.openOrders)} icon={Clock} tone="warning" hint={`${x.openBackorders} Rückstände`} href="/intern/versand" />
                <Stat label="Überfällige Forderungen" value={money(x.overdueCents)} icon={AlertTriangle} tone="danger" hint="Rechnungen über Fälligkeit" href="/intern/rechnungen?status=overdue" />
              </div>

              <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
                <Panel title="Umsatz der letzten 30 Tage" description="Netto je Tag aus allen Bestellungen">
                  <BarChart
                    title="Umsatz netto je Tag"
                    valueLabel="Umsatz netto"
                    format={euro}
                    data={x.daily.map((p) => ({ label: fmtDate(p.day), short: p.day.slice(8, 10) + ".", value: p.netCents / 100, detail: `${p.orders} Bestellungen` }))}
                  />
                </Panel>
                <Panel title="Zu erledigen" bodyClassName="p-2">
                  <ul>
                    {[
                      { n: x.creditHold, label: "Bestellungen in Kreditprüfung", href: "/intern/bestellungen?status=credit_hold", icon: CreditCard },
                      { n: x.awaitingPrepayment, label: "warten auf Vorkasse", href: "/intern/bestellungen?status=awaiting_prepayment", icon: Banknote },
                      { n: x.pendingCustomers, label: "Neukunden zur Freischaltung", href: "/intern/kunden?status=pending", icon: Building2 },
                      { n: x.openQuoteRequests, label: "offene Angebotsanfragen", href: "/intern/angebote?status=open", icon: FileSignature },
                      { n: x.openReturns, label: "Reklamationen in Prüfung", href: "/intern/retouren?status=requested", icon: RotateCcw },
                      { n: x.openBackorders, label: "offene Rückstände", href: "/intern/versand?tab=rueckstaende", icon: PackageX },
                    ].map((t) => (
                      <li key={t.label}>
                        <Link href={t.href} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm hover:bg-accent">
                          <t.icon className="size-4 text-muted-foreground" aria-hidden />
                          <span className="flex-1">{t.label}</span>
                          <span className={`min-w-8 rounded-full px-2 py-0.5 text-center text-xs font-semibold tabular ${t.n > 0 ? "bg-warning-soft text-warning" : "bg-muted text-muted-foreground"}`}>{t.n}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Panel>
              </div>
            </div>
          );
        }}
      </QueryView>
      <Panel title="Umsatz je Monat" description="Netto, letzte 12 Monate – hell markiert: vom Außendienst erfasst" className="mt-6">
        <QueryView query={months}>
          {(m) => (
            <BarChart
              title="Umsatz netto je Monat"
              valueLabel="Umsatz netto"
              partLabel="davon Außendienst"
              format={euro}
              height={220}
              data={m.map((p) => ({
                label: fmtMonth(p.month),
                short: fmtMonth(p.month).slice(0, 3),
                value: p.netCents / 100,
                part: p.repNetCents / 100,
                detail: `${number(p.orders)} Bestellungen · Außendienst ${p.netCents ? percent(p.repNetCents / p.netCents) : "–"}`,
              }))}
            />
          )}
        </QueryView>
      </Panel>
    </>
  );
}
