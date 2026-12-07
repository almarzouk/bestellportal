"use client";

import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileUp, Info, Plus, Trash2, XCircle } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { errorMessage, SubmitButton } from "@/components/app/form";
import { Panel } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { qk } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { VariantSearch } from "./variant-search";

interface Result {
  sku: string;
  status: "added" | "rounded" | "not-found" | "below-minimum" | "invalid";
  quantity?: number;
  message: string;
  line?: number;
}

const ok = (r: Result) => r.status === "added" || r.status === "rounded";

export function QuickOrder({ cartHref, companyId }: { cartHref: string; companyId?: string }) {
  const qc = useQueryClient();
  const [rows, setRows] = useState<{ sku: string; quantity: string; label?: string }[]>([{ sku: "", quantity: "" }]);
  const [paste, setPaste] = useState("");
  const [results, setResults] = useState<Result[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function send(path: string, body: unknown) {
    setError(null);
    setPending(true);
    try {
      const r = await api<{ results: Result[] }>(path, { method: "POST", body });
      setResults(r.results);
      qc.invalidateQueries({ queryKey: qk.cart });
      return r.results;
    } catch (e) {
      setError(errorMessage(e));
      return null;
    } finally {
      setPending(false);
    }
  }

  const lines = rows.filter((r) => r.sku.trim() && Number(r.quantity) > 0).map((r) => ({ sku: r.sku.trim().toUpperCase(), quantity: Math.floor(Number(r.quantity)) }));

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div className="space-y-6">
        <Panel title="Artikelnummern eingeben" description="Mengen in Basiseinheiten. Wir runden auf volle Verpackungseinheiten.">
          <div className="mb-4">
            <VariantSearch
              companyId={companyId}
              placeholder="Artikel suchen und hinzufügen"
              onSelect={(v) =>
                setRows((list) => {
                  const empty = list.findIndex((r) => !r.sku);
                  const row = { sku: v.sku, quantity: String(v.minOrderQuantity ?? v.quantityPerUnit ?? 1), label: `${v.productName} – ${v.name}` };
                  return empty >= 0 ? list.map((r, i) => (i === empty ? row : r)) : [...list, row];
                })
              }
            />
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!lines.length) return;
              const res = await send("/cart/quick-add", { lines });
              if (res) setRows((list) => list.filter((r) => res.some((x) => x.sku === r.sku.trim().toUpperCase() && !ok(x))).concat({ sku: "", quantity: "" }));
            }}
          >
            <div className="space-y-2">
              <div className="grid grid-cols-[1fr_110px_40px] gap-2 text-xs font-medium text-muted-foreground">
                <span>Artikelnummer</span>
                <span>Menge</span>
                <span className="sr-only">Entfernen</span>
              </div>
              {rows.map((r, i) => (
                <div key={i}>
                  <div className="grid grid-cols-[1fr_110px_40px] gap-2">
                    <Input
                      value={r.sku}
                      onChange={(e) => setRows((list) => list.map((x, j) => (j === i ? { sku: e.target.value, quantity: x.quantity } : x)))}
                      placeholder="z. B. NG-101-12345"
                      className="font-mono uppercase"
                      aria-label={`Artikelnummer Zeile ${i + 1}`}
                    />
                    <Input
                      type="number"
                      min={1}
                      value={r.quantity}
                      onChange={(e) => setRows((list) => list.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))}
                      aria-label={`Menge Zeile ${i + 1}`}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && i === rows.length - 1 && r.sku) {
                          e.preventDefault();
                          setRows((list) => [...list, { sku: "", quantity: "" }]);
                        }
                      }}
                    />
                    <Button type="button" variant="ghost" size="icon" onClick={() => setRows((list) => (list.length > 1 ? list.filter((_, j) => j !== i) : [{ sku: "", quantity: "" }]))} aria-label={`Zeile ${i + 1} entfernen`}>
                      <Trash2 />
                    </Button>
                  </div>
                  {r.label && <p className="mt-0.5 truncate pl-1 text-xs text-muted-foreground">{r.label}</p>}
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => setRows((list) => [...list, { sku: "", quantity: "" }])}>
                <Plus /> Zeile
              </Button>
              <SubmitButton pending={pending} disabled={!lines.length}>
                {lines.length ? `${lines.length} ${lines.length === 1 ? "Position" : "Positionen"} in den Warenkorb` : "In den Warenkorb"}
              </SubmitButton>
            </div>
          </form>
        </Panel>

        <Panel title="Liste einfügen oder Datei hochladen" description="Eine Zeile pro Artikel: Artikelnummer;Menge – z. B. aus Excel kopiert.">
          <Textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={5} placeholder={"NG-101-12345;24\nNG-402-06513;6"} className="font-mono text-sm" aria-label="Liste mit Artikelnummer und Menge" />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={!paste.trim() || pending}
              onClick={async () => {
                const res = await send("/cart/import-csv", { csv: paste.replace(/\t/g, ";") });
                if (res?.every(ok)) setPaste("");
              }}
            >
              Liste übernehmen
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv,text/plain"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (f.size > 200_000) return setError("Die Datei ist zu groß (max. 200 KB).");
                await send("/cart/import-csv", { csv: await f.text() });
                e.target.value = "";
              }}
            />
            <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={pending}>
              <FileUp /> CSV-Datei hochladen
            </Button>
          </div>
        </Panel>
      </div>

      <div className="space-y-4">
        {error && (
          <p role="alert" className="rounded-xl bg-destructive-soft px-4 py-3 text-sm text-destructive">
            {error}
          </p>
        )}
        {results ? (
          <Panel
            title="Ergebnis"
            description={`${results.filter(ok).length} von ${results.length} übernommen`}
            actions={
              <Button asChild size="sm">
                <Link href={cartHref}>Zum Warenkorb</Link>
              </Button>
            }
          >
            <ul className="space-y-2" aria-live="polite">
              {results.map((r, i) => (
                <li key={i} className={cn("flex gap-2 rounded-xl p-2.5 text-sm", ok(r) ? "bg-success-soft" : "bg-destructive-soft")}>
                  {ok(r) ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> : <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />}
                  <span>
                    <span className="font-mono font-medium">{r.sku}</span>
                    {r.line ? <span className="text-muted-foreground"> · Zeile {r.line}</span> : null}
                    <span className="block text-muted-foreground">{r.message}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        ) : (
          <div className="flex gap-3 rounded-2xl border bg-card p-5 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
            <p>
              Ideal für Stammkunden: Artikelnummern stehen auf Lieferschein, Rechnung und im Katalog. Unbekannte Nummern und Mengen unter dem Mindestbestellwert werden
              hier markiert, der Rest landet direkt im Warenkorb.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
