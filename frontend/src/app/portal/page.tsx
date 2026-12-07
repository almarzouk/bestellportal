"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ClipboardCheck, CreditCard, FileWarning, ListPlus, PackageOpen, ScanBarcode, ShoppingBasket } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAction } from "@/components/app/form";
import { Money, Panel, ProgressBar, Stat, StatusBadge } from "@/components/app/page";
import { EmptyState, QueryView } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { api, type Paged } from "@/lib/api";
import { fmtDate, money } from "@/lib/format";
import { ORDER_STATUS } from "@/lib/labels";
import { qk, useCredit } from "@/lib/queries";
import { hasRole, useSession } from "@/lib/session";
import type { OrderListItem } from "@/lib/types";

interface Template {
  id: string;
  name: string;
  isShared: boolean;
  createdBy: string;
  itemCount: number;
}

export default function PortalHome() {
  const me = useSession();
  const router = useRouter();
  const credit = useCredit();
  const orders = useQuery({ queryKey: ["orders", { home: true }], queryFn: () => api<Paged<OrderListItem>>("/orders", { query: { pageSize: 6 } }) });
  const templates = useQuery({ queryKey: ["order-templates"], queryFn: () => api<Template[]>("/order-templates") });
  const isApprover = hasRole(me, "approver", "customer_admin");
  const approvals = useQuery({
    queryKey: ["approval-requests", "pending"],
    queryFn: () => api<{ id: string }[]>("/approval-requests", { query: { status: "pending" } }),
    enabled: isApprover,
  });
  const toCart = useAction((id: string) => api(`/order-templates/${id}/to-cart`, { method: "POST" }), {
    success: "Bestellliste in den Warenkorb gelegt",
    invalidate: [qk.cart],
    onSuccess: () => router.push("/portal/warenkorb"),
  });
  const c = credit.data;
  const hour = new Date().getHours();
  const greeting = hour < 11 ? "Guten Morgen" : hour < 18 ? "Guten Tag" : "Guten Abend";

  return (
    <div className="space-y-8">
      <section className="overflow-hidden rounded-3xl bg-[#0f2321] p-6 text-white sm:p-8">
        <div className="grid gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <p className="text-sm text-white/70">{me.companyName}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
              {greeting}, {me.name.split(" ")[0]}
            </h1>
            <p className="mt-2 max-w-xl text-sm text-white/70">Bestellen Sie zu Ihren vereinbarten Konditionen. Bestellungen bis 14 Uhr liefern wir am nächsten Werktag.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild className="bg-white text-[#0f2321] hover:bg-white/90">
              <Link href="/portal/katalog">
                <ShoppingBasket /> Katalog
              </Link>
            </Button>
            <Button asChild variant="outline" className="border-white/30 bg-transparent text-white hover:bg-white/10">
              <Link href="/portal/schnellbestellung">
                <ScanBarcode /> Schnellbestellung
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Freier Kreditrahmen" value={c ? money(c.availableCents) : "…"} hint={c ? `von ${money(c.limitCents)}` : undefined} icon={CreditCard} tone="primary" href="/portal/konto" />
        <Stat label="Offene Rechnungen" value={c ? money(c.openInvoicesCents) : "…"} hint={c ? `${c.openInvoiceCount} Rechnungen` : undefined} icon={PackageOpen} tone="info" href="/portal/rechnungen" />
        <Stat
          label="Überfällig"
          value={c ? money(c.overdueCents) : "…"}
          hint={c && c.overdueInvoiceCount > 0 ? `${c.overdueInvoiceCount} Rechnungen – bitte begleichen` : "Alles bezahlt"}
          icon={FileWarning}
          tone={c && c.overdueCents > 0 ? "danger" : "success"}
          href="/portal/rechnungen?status=overdue"
        />
        {isApprover ? (
          <Stat label="Freigaben offen" value={approvals.data?.length ?? "…"} hint="Bestellungen Ihrer Kolleginnen und Kollegen" icon={ClipboardCheck} tone={approvals.data?.length ? "warning" : "neutral"} href="/portal/freigaben" />
        ) : (
          <Stat label="Zahlungsziel" value={c?.paymentTerm?.netDays ? `${c.paymentTerm.netDays} Tage` : "–"} hint={c?.paymentTerm?.label} icon={ClipboardCheck} tone="neutral" />
        )}
      </div>

      {c && (
        <div className="rounded-2xl border bg-card p-4 shadow-[var(--shadow-card)]">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="font-medium">Auslastung Kreditrahmen</span>
            <span className="tabular text-muted-foreground">
              {money(c.usedCents)} von {money(c.limitCents)}
            </span>
          </div>
          <ProgressBar value={c.utilization} tone={c.utilization > 0.9 ? "danger" : c.utilization > 0.75 ? "warning" : "primary"} label="Auslastung Kreditrahmen" />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <Panel
          title="Letzte Bestellungen"
          bodyClassName="p-0"
          actions={
            <Button asChild variant="ghost" size="sm">
              <Link href="/portal/bestellungen">
                Alle <ArrowRight />
              </Link>
            </Button>
          }
        >
          <QueryView query={orders} empty={<EmptyState className="m-5" title="Noch keine Bestellungen" />}>
            {(d) => (
              <ul className="divide-y">
                {d.items.map((o) => (
                  <li key={o.id}>
                    <Link href={`/portal/bestellungen/${o.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-accent/60">
                      <div className="min-w-0">
                        <p className="font-medium tabular">{o.orderNumber}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {fmtDate(o.createdAt)} · {o.placedBy}
                          {o.customerReference && ` · ${o.customerReference}`}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <Money cents={o.netCents} className="text-sm font-medium" />
                        <StatusBadge map={ORDER_STATUS} value={o.status} />
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </QueryView>
        </Panel>
        <Panel
          title="Bestelllisten"
          description="Mit einem Klick in den Warenkorb"
          actions={
            <Button asChild variant="ghost" size="sm">
              <Link href="/portal/bestelllisten">Verwalten</Link>
            </Button>
          }
        >
          <QueryView
            query={templates}
            empty={<EmptyState icon={ListPlus} title="Noch keine Bestelllisten" hint="Speichern Sie einen Warenkorb als Liste für wiederkehrende Bestellungen." />}
          >
            {(list) => (
              <ul className="space-y-2">
                {list.slice(0, 5).map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2 rounded-xl border p-3">
                    <div className="min-w-0">
                      <Link href={`/portal/bestelllisten/${t.id}`} className="block truncate text-sm font-medium hover:text-primary">
                        {t.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {t.itemCount} Artikel · {t.isShared ? "für alle" : "privat"}
                      </p>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => toCart.mutate(t.id)} disabled={toCart.isPending}>
                      In den Warenkorb
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </QueryView>
        </Panel>
      </div>
    </div>
  );
}
