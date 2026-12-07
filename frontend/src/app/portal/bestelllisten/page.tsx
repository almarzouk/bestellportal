"use client";

import { useQuery } from "@tanstack/react-query";
import { ListChecks, ShoppingCart, Trash2, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ActionDialog, useAction } from "@/components/app/form";
import { PageHeader } from "@/components/app/page";
import { EmptyState, QueryView } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { qk } from "@/lib/queries";

interface Template {
  id: string;
  name: string;
  isShared: boolean;
  createdAt: string;
  createdBy: string;
  itemCount: number;
}

export default function TemplatesPage() {
  const router = useRouter();
  const q = useQuery({ queryKey: ["order-templates"], queryFn: () => api<Template[]>("/order-templates") });
  const toCart = useAction((id: string) => api(`/order-templates/${id}/to-cart`, { method: "POST" }), {
    success: "Artikel in den Warenkorb gelegt",
    invalidate: [qk.cart],
    onSuccess: () => router.push("/portal/warenkorb"),
  });
  const del = useAction((id: string) => api(`/order-templates/${id}`, { method: "DELETE" }), { success: "Bestellliste gelöscht", invalidate: [["order-templates"]] });
  return (
    <>
      <PageHeader title="Bestelllisten" description="Wiederkehrende Bestellungen als Vorlage. Neue Listen legen Sie aus dem Warenkorb an." />
      <QueryView
        query={q}
        empty={
          <EmptyState
            icon={ListChecks}
            title="Noch keine Bestelllisten"
            hint="Füllen Sie den Warenkorb und speichern Sie ihn als Bestellliste."
            action={
              <Button asChild>
                <Link href="/portal/katalog">Zum Katalog</Link>
              </Button>
            }
          />
        }
      >
        {(list) => (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {list.map((t) => (
              <li key={t.id} className="flex flex-col rounded-2xl border bg-card p-5 shadow-[var(--shadow-card)]">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/portal/bestelllisten/${t.id}`} className="font-semibold hover:text-primary">
                    {t.name}
                  </Link>
                  {t.isShared && (
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Users className="size-3.5" aria-hidden /> geteilt
                    </span>
                  )}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t.itemCount} Artikel · {t.createdBy} · {fmtDate(t.createdAt)}
                </p>
                <div className="mt-4 flex gap-2">
                  <Button size="sm" onClick={() => toCart.mutate(t.id)} disabled={toCart.isPending}>
                    <ShoppingCart /> In den Warenkorb
                  </Button>
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/portal/bestelllisten/${t.id}`}>Bearbeiten</Link>
                  </Button>
                  <ActionDialog
                    trigger={
                      <Button size="sm" variant="ghost" className="ml-auto" aria-label={`${t.name} löschen`}>
                        <Trash2 />
                      </Button>
                    }
                    title={`„${t.name}“ löschen?`}
                    confirmLabel="Löschen"
                    destructive
                    pending={del.isPending}
                    onConfirm={() => del.mutateAsync(t.id)}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </QueryView>
    </>
  );
}
