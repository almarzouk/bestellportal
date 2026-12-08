"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, KeyRound } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { DemoAccountList, useDemoAccounts, useSignIn } from "@/components/app/demo-login";
import { Field, SubmitButton } from "@/components/app/form";
import { Input } from "@/components/ui/input";

const schema = z.object({
  email: z.string().trim().email("Bitte eine gültige E-Mail-Adresse eingeben."),
  password: z.string().min(1, "Bitte das Passwort eingeben."),
});

function LoginForm() {
  const params = useSearchParams();
  const { signIn, error, busy } = useSignIn(params.get("weiter"));
  const demo = useDemoAccounts();
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { email: "", password: "" } });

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
        <DemoAccountList accounts={demo.data} busy={busy} onSignIn={(a) => signIn(a.email, a.password, a.email)} />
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
