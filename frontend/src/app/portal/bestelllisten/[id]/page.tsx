"use client";

import { useQuery } from "@tanstack/react-query";
import { Save, ShoppingCart, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { use, useEffect, useState } from "react";
import { useAction } from "@/components/app/form";
import { PageHeader, Panel } from "@/components/app/page";
import { ErrorState, LoadingState } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { money } from "@/lib/format";
import { qk } from "@/lib/queries";

interface TemplateDetail {
  id: string;
  name: string;
  isShared: boolean;
  items: { variantId: string; quantity: number; sku: string; name: string; baseUnit?: string; unitPriceCents?: number | null }[];
}

export default function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const q = useQuery({ queryKey: ["order-templates", id], queryFn: () => api<TemplateDetail>(`/order-templates/${id}`) });
  const [name, setName] = useState("");
  const [shared, setShared] = useState(true);
  const [items, setItems] = useState<TemplateDetail["items"]>([]);
  useEffect(() => {
    if (q.data) {
      setName(q.data.name);
      setShared(q.data.isShared);
      setItems(q.data.items);
    }
  }, [q.data]);
  const save = useAction(
    () => api(`/order-templates/${id}`, { method: "PATCH", body: { name, isShared: shared, items: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })) } }),
    { success: "Bestellliste gespeichert", invalidate: [["order-templates"]] },
  );
  const toCart = useAction(() => api(`/order-templates/${id}/to-cart`, { method: "POST" }), {
    success: "Artikel in den Warenkorb gelegt",
    invalidate: [qk.cart],
    onSuccess: () => router.push("/portal/warenkorb"),
  });
  if (q.isPending) return <LoadingState />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <>
      <PageHeader
        back={{ href: "/portal/bestelllisten", label: "Bestelllisten" }}
        title={q.data.name}
        actions={
          <>
            <Button variant="outline" onClick={() => save.mutate()} disabled={save.isPending}>
              <Save /> Speichern
            </Button>
            <Button onClick={() => toCart.mutate()} disabled={toCart.isPending}>
              <ShoppingCart /> In den Warenkorb
            </Button>
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <Panel title="Artikel" bodyClassName="p-0">
          <ul className="divide-y">
            {items.map((i, idx) => (
              <li key={i.variantId} className="flex items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{i.name}</p>
                  <p className="text-xs text-muted-foreground tabular">
                    {i.sku}
                    {i.unitPriceCents != null && ` · aktuell ${money(i.unitPriceCents)}`}
                  </p>
                </div>
                <Input
                  type="number"
                  min={1}
                  value={i.quantity}
                  onChange={(e) => setItems((list) => list.map((x, j) => (j === idx ? { ...x, quantity: Math.max(1, Number(e.target.value) || 1) } : x)))}
                  className="w-24 text-right"
                  aria-label={`Menge ${i.name}`}
                />
                <Button variant="ghost" size="icon" onClick={() => setItems((list) => list.filter((_, j) => j !== idx))} aria-label={`${i.name} entfernen`}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Einstellungen">
          <div className="space-y-4">
            <label className="block space-y-1.5 text-sm font-medium">
              Name
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={shared} onChange={(e) => setShared(e.target.checked)} />
              Für alle im Unternehmen sichtbar
            </label>
            <p className="text-xs text-muted-foreground">Mengen werden beim Übernehmen in den Warenkorb auf volle Verpackungseinheiten gerundet.</p>
          </div>
        </Panel>
      </div>
    </>
  );
}
