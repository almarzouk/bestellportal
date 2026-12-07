"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Building2, Headset, KeyRound, ShieldCheck, Truck, UserCheck, Users } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { errorMessage, Field, SubmitButton } from "@/components/app/form";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { homeFor, meQueryKey, type Me } from "@/lib/session";

const schema = z.object({
  email: z.string().trim().email("Bitte eine gültige E-Mail-Adresse eingeben."),
  password: z.string().min(1, "Bitte das Passwort eingeben."),
});

interface DemoAccount {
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

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const demo = useQuery({ queryKey: ["demo-accounts"], queryFn: () => api<DemoAccount[]>("/auth/demo-accounts") });
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { email: "", password: "" } });

  async function signIn(email: string, password: string, key: string) {
    setError(null);
    setBusy(key);
    try {
      const me = await api<Me>("/auth/login", { method: "POST", body: { email, password } });
      qc.setQueryData(meQueryKey, me);
      const next = params.get("weiter");
      router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : homeFor(me));
    } catch (e) {
      setError(errorMessage(e));
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto grid max-w-6xl gap-10 px-4 py-10 lg:grid-cols-[1fr_1.1fr] lg:py-16">
      <section aria-labelledby="login-title" className="self-start rounded-2xl border bg-card p-6 shadow-[var(--shadow-card)] sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-primary-soft text-primary">
            <KeyRound className="size-5" aria-hidden />
          </span>
          <div>
            <h1 id="login-title" className="text-xl font-semibold tracking-tight">Anmelden</h1>
            <p className="text-sm text-muted-foreground">Für Geschäftskunden und Mitarbeitende</p>
          </div>
        </div>
        <form onSubmit={form.handleSubmit((v) => signIn(v.email, v.password, "form"))} className="space-y-4" noValidate>
          <Field label="E-Mail-Adresse" htmlFor="email" error={form.formState.errors.email?.message}>
            <Input id="email" type="email" autoComplete="username" {...form.register("email")} />
          </Field>
          <Field label="Passwort" htmlFor="password" error={form.formState.errors.password?.message}>
            <Input id="password" type="password" autoComplete="current-password" {...form.register("password")} />
          </Field>
          {error && (
            <p role="alert" className="rounded-xl bg-destructive-soft px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          <SubmitButton pending={busy === "form"} className="w-full">
            Anmelden <ArrowRight />
          </SubmitButton>
        </form>
        <p className="mt-6 text-center text-sm text-muted-foreground">
          Noch kein Kundenkonto?{" "}
          <Link href="/registrieren" className="font-medium text-primary hover:underline">
            Geschäftskonto beantragen
          </Link>
        </p>
      </section>

      <section aria-labelledby="demo-title">
        <p className="text-xs font-semibold tracking-wider text-primary uppercase">Live-Demo</p>
        <h2 id="demo-title" className="mt-1 text-2xl font-semibold tracking-tight text-balance">
          Großhandel für Gastronomie – online bestellen mit Ihren Konditionen
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Wählen Sie eine Rolle, um das Portal mit Beispieldaten zu erkunden. Demo-Konten können alles ansehen, aber nichts ändern.
        </p>
        {demo.data && demo.data.length > 0 ? (
          <ul className="mt-5 grid gap-2 sm:grid-cols-2">
            {demo.data.map((a) => {
              const Icon = icons[a.role] ?? Users;
              return (
                <li key={a.email}>
                  <button
                    type="button"
                    onClick={() => signIn(a.email, a.password, a.email)}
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
        ) : (
          <p className="mt-5 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Auf dieser Instanz sind keine Demo-Konten freigeschaltet.</p>
        )}
        <dl className="mt-6 grid grid-cols-3 gap-3 text-center">
          {[
            ["1.100+", "Artikel"],
            ["120", "Geschäftskunden"],
            ["24 h", "Lieferung"],
          ].map(([v, l]) => (
            <div key={l} className="rounded-xl bg-card p-3 shadow-[var(--shadow-card)]">
              <dt className="text-xs text-muted-foreground">{l}</dt>
              <dd className="text-lg font-semibold tabular">{v}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
