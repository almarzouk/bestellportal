"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { errorMessage, Field, SubmitButton } from "@/components/app/form";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";

const schema = z.object({
  name: z.string().trim().min(2, "Firmenname fehlt."),
  legalForm: z.string().trim().max(20).optional(),
  vatId: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^DE\d{9}$/, "USt-IdNr. im Format DE + 9 Ziffern."),
  industry: z.string().trim().max(60).optional(),
  phone: z.string().trim().max(40).optional(),
  street: z.string().trim().min(3, "Straße und Hausnummer fehlen."),
  postalCode: z.string().trim().regex(/^\d{5}$/, "Fünfstellige PLZ."),
  city: z.string().trim().min(2, "Ort fehlt."),
  firstName: z.string().trim().min(1, "Vorname fehlt."),
  lastName: z.string().trim().min(1, "Nachname fehlt."),
  email: z.string().trim().email("Ungültige E-Mail-Adresse."),
  password: z.string().min(12, "Mindestens 12 Zeichen."),
  acceptPrivacy: z.literal(true, { error: "Bitte die Datenschutzhinweise bestätigen." }),
});
type Form = z.infer<typeof schema>;

export default function RegisterPage() {
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const f = useForm<Form>({ resolver: zodResolver(schema) });
  const e = f.formState.errors;

  if (done)
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <CheckCircle2 className="mx-auto size-12 text-success" aria-hidden />
        <h1 className="mt-4 text-2xl font-semibold">Antrag eingegangen</h1>
        <p className="mt-2 text-muted-foreground">
          Wir prüfen Ihre Angaben und die USt-IdNr. Sobald Ihr Konto freigeschaltet ist, erhalten Sie eine E-Mail und können mit Ihren Konditionen bestellen.
        </p>
        <Link href="/login" className="mt-6 inline-block font-medium text-primary hover:underline">
          Zur Anmeldung
        </Link>
      </div>
    );

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">Geschäftskonto beantragen</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Nur für Gewerbetreibende. Alle Preise verstehen sich netto zzgl. Umsatzsteuer. Nach Prüfung Ihrer USt-IdNr. schalten wir das Konto frei.
      </p>
      <form
        noValidate
        className="mt-8 space-y-8"
        onSubmit={f.handleSubmit(async (v) => {
          setError(null);
          try {
            await api("/auth/register", {
              method: "POST",
              body: {
                company: { name: v.name, legalForm: v.legalForm || undefined, vatId: v.vatId, industry: v.industry || undefined, phone: v.phone || undefined, street: v.street, postalCode: v.postalCode, city: v.city },
                user: { firstName: v.firstName, lastName: v.lastName, email: v.email, password: v.password },
                acceptPrivacy: true,
              },
            });
            setDone(true);
          } catch (err) {
            setError(errorMessage(err));
          }
        })}
      >
        <fieldset className="grid gap-4 rounded-2xl border bg-card p-5 sm:grid-cols-2">
          <legend className="px-1 text-sm font-semibold">Unternehmen</legend>
          <Field label="Firmenname" htmlFor="name" error={e.name?.message} required className="sm:col-span-2">
            <Input id="name" autoComplete="organization" {...f.register("name")} />
          </Field>
          <Field label="Rechtsform" htmlFor="legalForm" hint="z. B. GmbH, KG, e. K.">
            <Input id="legalForm" {...f.register("legalForm")} />
          </Field>
          <Field label="USt-IdNr." htmlFor="vatId" error={e.vatId?.message} required>
            <Input id="vatId" placeholder="DE123456789" {...f.register("vatId")} />
          </Field>
          <Field label="Branche" htmlFor="industry" hint="z. B. Hotel, Restaurant, Kantine">
            <Input id="industry" {...f.register("industry")} />
          </Field>
          <Field label="Telefon" htmlFor="phone">
            <Input id="phone" type="tel" autoComplete="tel" {...f.register("phone")} />
          </Field>
          <Field label="Straße und Hausnummer" htmlFor="street" error={e.street?.message} required className="sm:col-span-2">
            <Input id="street" autoComplete="street-address" {...f.register("street")} />
          </Field>
          <Field label="PLZ" htmlFor="postalCode" error={e.postalCode?.message} required>
            <Input id="postalCode" inputMode="numeric" autoComplete="postal-code" {...f.register("postalCode")} />
          </Field>
          <Field label="Ort" htmlFor="city" error={e.city?.message} required>
            <Input id="city" autoComplete="address-level2" {...f.register("city")} />
          </Field>
        </fieldset>
        <fieldset className="grid gap-4 rounded-2xl border bg-card p-5 sm:grid-cols-2">
          <legend className="px-1 text-sm font-semibold">Ansprechperson (wird Kundenadmin)</legend>
          <Field label="Vorname" htmlFor="firstName" error={e.firstName?.message} required>
            <Input id="firstName" autoComplete="given-name" {...f.register("firstName")} />
          </Field>
          <Field label="Nachname" htmlFor="lastName" error={e.lastName?.message} required>
            <Input id="lastName" autoComplete="family-name" {...f.register("lastName")} />
          </Field>
          <Field label="E-Mail" htmlFor="email" error={e.email?.message} required>
            <Input id="email" type="email" autoComplete="email" {...f.register("email")} />
          </Field>
          <Field label="Passwort" htmlFor="password" error={e.password?.message} hint="Mindestens 12 Zeichen" required>
            <Input id="password" type="password" autoComplete="new-password" {...f.register("password")} />
          </Field>
        </fieldset>
        <div className="flex items-start gap-3">
          <Checkbox id="privacy" onCheckedChange={(c) => f.setValue("acceptPrivacy", c === true ? true : (undefined as never), { shouldValidate: true })} />
          <label htmlFor="privacy" className="text-sm">
            Ich habe die{" "}
            <Link href="/datenschutz" className="text-primary underline" target="_blank">
              Datenschutzhinweise
            </Link>{" "}
            gelesen.
            {e.acceptPrivacy && <span className="block text-destructive">{e.acceptPrivacy.message}</span>}
          </label>
        </div>
        {error && (
          <p role="alert" className="rounded-xl bg-destructive-soft px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <SubmitButton pending={f.formState.isSubmitting}>Konto beantragen</SubmitButton>
      </form>
    </div>
  );
}
