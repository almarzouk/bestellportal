"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Building2, Headset, ShieldCheck, Truck, UserCheck, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorMessage } from "@/components/app/form";
import { api } from "@/lib/api";
import { homeFor, meQueryKey, type Me } from "@/lib/session";

export interface DemoAccount {
  role: string;
  label: string;
  portal: string;
  email: string;
  password: string;
}

const icons: Record<string, React.ComponentType<{ className?: string }>> = {
  buyer: Users,
  approver: UserCheck,
  customer_admin: Building2,
  inside_sales: Headset,
  field_sales: Truck,
  admin: ShieldCheck,
};

/** Anmeldung (Formular oder Demo-Rolle) mit Weiterleitung auf die Startseite der Rolle. */
export function useSignIn(next?: string | null) {
  const router = useRouter();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function signIn(email: string, password: string, key: string) {
    setError(null);
    setBusy(key);
    try {
      const me = await api<Me>("/auth/login", { method: "POST", body: { email, password } });
      qc.setQueryData(meQueryKey, me);
      router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : homeFor(me));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(null);
    }
  }

  return { signIn, error, busy };
}

export function useDemoAccounts() {
  return useQuery({ queryKey: ["demo-accounts"], queryFn: () => api<DemoAccount[]>("/auth/demo-accounts") });
}

/** Ein-Klick-Anmeldung je Demo-Rolle */
export function DemoAccountList({
  accounts,
  busy,
  onSignIn,
  className,
}: {
  accounts: DemoAccount[] | undefined;
  busy: string | null;
  onSignIn: (a: DemoAccount) => void;
  className?: string;
}) {
  if (accounts === undefined) {
    return (
      <ul className={className ?? "mt-5 grid gap-2 sm:grid-cols-2"} aria-busy="true" aria-label="Demo-Rollen werden geladen">
        {Array.from({ length: 6 }, (_, i) => (
          <li key={i} className="h-[62px] animate-pulse rounded-xl border bg-muted/60" />
        ))}
      </ul>
    );
  }
  if (accounts.length === 0) {
    return <p className="mt-5 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Auf dieser Instanz sind keine Demo-Konten freigeschaltet.</p>;
  }
  return (
    <ul className={className ?? "mt-5 grid gap-2 sm:grid-cols-2"}>
      {accounts.map((a) => {
        const Icon = icons[a.role] ?? Users;
        return (
          <li key={a.email}>
            <button
              type="button"
              onClick={() => onSignIn(a)}
              disabled={busy !== null}
              className="group flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-left transition-colors hover:border-primary/40 hover:bg-primary-soft/40 disabled:opacity-60"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground group-hover:bg-primary group-hover:text-primary-foreground">
                <Icon className="size-4" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">{a.label}</span>
                <span className="block truncate text-xs text-muted-foreground">{a.portal}</span>
              </span>
              <ArrowRight className="ml-auto size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
