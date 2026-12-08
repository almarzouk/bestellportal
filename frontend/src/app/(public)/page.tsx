"use client";

import {
  ArrowRight,
  BadgePercent,
  ClipboardCheck,
  FileText,
  LogIn,
  PlugZap,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Truck,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { DemoAccountList, useDemoAccounts, useSignIn } from "@/components/app/demo-login";
import { buttonVariants } from "@/components/ui/button";
import { homeFor, useMe } from "@/lib/session";

const features = [
  {
    icon: ShoppingCart,
    title: "Bestellen rund um die Uhr",
    text: "Katalog mit über 1.100 Artikeln, Schnellbestellung per Artikelnummer oder CSV, Bestelllisten und Wunschliefertermin.",
  },
  {
    icon: BadgePercent,
    title: "Ihre Konditionen, sichtbar",
    text: "Vertrags-, Kunden- und Staffelpreise sowie Aktionen. An jeder Position steht, woher der Preis kommt.",
  },
  {
    icon: ClipboardCheck,
    title: "Freigaben im Vier-Augen-Prinzip",
    text: "Bestelllimits je Person, Wertgrenzen und Budgets je Kostenstelle. Größere Bestellungen gibt die Leitung frei.",
  },
  {
    icon: Wallet,
    title: "Kreditrahmen im Blick",
    text: "Prüfung bei jeder Bestellung, Kontoauszug im Portal und begründete Freigabe gesperrter Kunden durch den Innendienst.",
  },
  {
    icon: FileText,
    title: "Belege und XRechnung",
    text: "Lieferscheine und Rechnungen als PDF und XRechnung (UBL), Retouren mit Gutschrift, überfällige Rechnungen markiert.",
  },
  {
    icon: Truck,
    title: "Innendienst und Versand",
    text: "Auftragseingang, Teillieferungen und Rückstände, Kundenakte, Bestellung im Namen des Kunden, Berichte mit CSV-Export.",
  },
  {
    icon: Smartphone,
    title: "Außendienst unterwegs",
    text: "Mobile App für eigene Kunden: Besuchsberichte mit Wiedervorlage, Bestellerfassung vor Ort und Angebote.",
  },
  {
    icon: PlugZap,
    title: "ERP angebunden",
    text: "REST-API mit Schlüsseln und Bereichen, signierte Webhooks mit Wiederholung und CSV-Importe.",
  },
  {
    icon: ShieldCheck,
    title: "Datenschutz nach DSGVO",
    text: "Datenauskunft, Kontolöschung und Prüfprotokoll. Keine Tracker, Schriften vom eigenen Server.",
  },
];

const roles = [
  ["Einkäufer", "bestellt im Kundenportal zu den eigenen Preisen"],
  ["Freigeber", "gibt Bestellungen über dem Limit frei"],
  ["Kundenadmin", "verwaltet Nutzer, Limits und Kostenstellen"],
  ["Innendienst", "steuert Aufträge, Versand, Preise und Kredit"],
  ["Außendienst", "betreut Kunden vor Ort am Handy"],
  ["Admin", "verwaltet Katalog, Konditionen und ERP-Zugänge"],
];

export default function LandingPage() {
  const me = useMe();
  const demo = useDemoAccounts();
  const { signIn, error, busy } = useSignIn();

  return (
    <>
      <section className="border-b bg-card">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-12 lg:grid-cols-[1fr_1.15fr] lg:py-20">
          <div>
            <p className="text-xs font-semibold tracking-wider text-primary uppercase">B2B-Bestellportal für den Großhandel</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
              Gastronomie-Großhandel online: Ihre Kunden bestellen selbst, zu ihren Konditionen
            </h1>
            <p className="mt-4 text-base text-muted-foreground">
              BestellPortal verbindet Kundenportal, Innendienst, Außendienst und ERP. Hotels, Restaurants und Kantinen bestellen rund um die Uhr, mit
              Freigaben, Kreditrahmen und XRechnung, und Ihr Team sieht jeden Auftrag an einem Ort.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              {me.data ? (
                <Link href={homeFor(me.data)} className={buttonVariants({ size: "lg" })}>
                  Zu meinem Bereich <ArrowRight />
                </Link>
              ) : (
                <Link href="/login" className={buttonVariants({ size: "lg" })}>
                  <LogIn /> Anmelden
                </Link>
              )}
              <a href="#demo" className={buttonVariants({ variant: "outline", size: "lg" })}>
                Demo mit einem Klick testen
              </a>
            </div>
            <dl className="mt-8 grid max-w-md grid-cols-3 gap-3 text-center">
              {[
                ["1.100+", "Artikel"],
                ["120", "Geschäftskunden"],
                ["6", "Rollen"],
              ].map(([v, l]) => (
                <div key={l} className="rounded-xl bg-background p-3">
                  <dt className="text-xs text-muted-foreground">{l}</dt>
                  <dd className="text-lg font-semibold tabular">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/startseite/portal.jpg"
              alt="Kundenportal mit Kreditrahmen, offenen Rechnungen und letzten Bestellungen"
              width={1600}
              height={1000}
              className="w-full rounded-2xl border shadow-[var(--shadow-card)]"
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/startseite/aussendienst.jpg"
              alt="Außendienst-App auf dem Handy"
              width={416}
              height={900}
              loading="lazy"
              className="absolute -bottom-6 -left-4 hidden w-28 rounded-2xl border-4 border-card shadow-[var(--shadow-card)] sm:block lg:w-32"
            />
          </div>
        </div>
      </section>

      <section aria-labelledby="funktionen" className="mx-auto max-w-6xl px-4 py-14">
        <h2 id="funktionen" className="text-2xl font-semibold tracking-tight">
          Was BestellPortal für Ihren Großhandel erledigt
        </h2>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Weniger Bestellungen per Telefon, Fax und E-Mail, weniger Rückfragen zu Preisen, und jede Bestellung landet geprüft im Warenwirtschaftssystem.
        </p>
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map(({ icon: Icon, title, text }) => (
            <li key={title} className="rounded-2xl border bg-card p-5 shadow-[var(--shadow-card)]">
              <span className="grid size-10 place-items-center rounded-xl bg-primary-soft text-primary">
                <Icon className="size-5" aria-hidden />
              </span>
              <h3 className="mt-4 font-semibold">{title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="demo-titel" id="demo" className="scroll-mt-8 border-y bg-card">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 lg:grid-cols-[1fr_1.2fr]">
          <div>
            <p className="text-xs font-semibold tracking-wider text-primary uppercase">Live-Demo</p>
            <h2 id="demo-titel" className="mt-1 text-2xl font-semibold tracking-tight">
              Jede Rolle mit einem Klick ausprobieren
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Wählen Sie eine Rolle und erkunden Sie das Portal mit Beispieldaten des fiktiven Großhändlers Nordgroß Gastrobedarf. Demo-Konten
              können alles ansehen, aber nichts ändern. Die Daten werden jede Nacht zurückgesetzt.
            </p>
            <dl className="mt-6 space-y-2 text-sm">
              {roles.map(([r, d]) => (
                <div key={r} className="flex gap-2">
                  <dt className="w-28 shrink-0 font-medium">{r}</dt>
                  <dd className="text-muted-foreground">{d}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div>
            <DemoAccountList accounts={demo.data} busy={busy} onSignIn={(a) => signIn(a.email, a.password, a.email)} className="grid gap-2 sm:grid-cols-2" />
            {error && (
              <p role="alert" className="mt-3 rounded-xl bg-destructive-soft px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            )}
            <p className="mt-4 text-sm text-muted-foreground">
              Sie haben ein Kundenkonto?{" "}
              <Link href="/login" className="font-medium text-primary hover:underline">
                Mit E-Mail und Passwort anmelden
              </Link>{" "}
              oder{" "}
              <Link href="/registrieren" className="font-medium text-primary hover:underline">
                Geschäftskonto beantragen
              </Link>
              .
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
