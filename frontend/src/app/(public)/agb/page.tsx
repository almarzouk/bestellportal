import type { Metadata } from "next";
import { Prose } from "@/components/app/prose";

export const metadata: Metadata = { title: "AGB" };

export default function Agb() {
  return (
    <Prose title="Allgemeine Geschäftsbedingungen" updated="Dezember 2026">
      <p className="rounded-xl bg-warning-soft p-4 text-sm text-warning">Muster-AGB eines fiktiven Großhändlers für die Demo. Kein rechtsverbindliches Angebot.</p>
      <h2>§ 1 Geltungsbereich</h2>
      <p>Diese Bedingungen gelten ausschließlich gegenüber Unternehmern im Sinne von § 14 BGB. Ein Verkauf an Verbraucher findet nicht statt.</p>
      <h2>§ 2 Vertragsschluss</h2>
      <p>
        Die Darstellung im Portal ist kein bindendes Angebot. Mit dem Absenden einer Bestellung gibt der Kunde ein Angebot ab, das wir durch Auftragsbestätigung
        oder Auslieferung annehmen. Bestellungen, die eine interne Freigabe beim Kunden erfordern, gelten erst nach dieser Freigabe als abgegeben.
      </p>
      <h2>§ 3 Preise und Zahlung</h2>
      <p>
        Alle Preise verstehen sich netto zuzüglich der gesetzlichen Umsatzsteuer. Es gelten die im Kundenkonto hinterlegten Konditionen und Zahlungsziele.
        Übersteigt eine Bestellung den eingeräumten Kreditrahmen, behalten wir uns Vorkasse vor.
      </p>
      <h2>§ 4 Lieferung</h2>
      <p>Teillieferungen sind zulässig, soweit zumutbar. Lieferdaten sind unverbindlich, sofern nicht ausdrücklich zugesagt.</p>
      <h2>§ 5 Mängel und Rücksendungen</h2>
      <p>Offensichtliche Mängel sind innerhalb von 5 Werktagen über das Portal anzuzeigen (§ 377 HGB). Gutschriften erfolgen nach Prüfung der Rücksendung.</p>
      <h2>§ 6 Eigentumsvorbehalt</h2>
      <p>Die Ware bleibt bis zur vollständigen Bezahlung aller Forderungen aus der Geschäftsbeziehung unser Eigentum.</p>
    </Prose>
  );
}
