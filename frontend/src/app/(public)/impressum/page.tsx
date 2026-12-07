import type { Metadata } from "next";
import { Prose } from "@/components/app/prose";

export const metadata: Metadata = { title: "Impressum" };

export default function Impressum() {
  return (
    <Prose title="Impressum">
      <p className="rounded-xl bg-warning-soft p-4 text-sm text-warning">
        Dies ist ein Demonstrationsprojekt. Das Unternehmen „Nordgroß Gastrobedarf GmbH“ und alle Daten sind frei erfunden.
      </p>
      <h2>Angaben gemäß § 5 DDG</h2>
      <p>
        Nordgroß Gastrobedarf GmbH (fiktiv)
        <br />
        Großmarktweg 12
        <br />
        20539 Hamburg
      </p>
      <p>
        Vertreten durch die Geschäftsführung: Katrin Albers (fiktiv)
        <br />
        Registergericht: Amtsgericht Hamburg, HRB 000000 (fiktiv)
        <br />
        USt-IdNr.: DE999999999 (fiktiv)
      </p>
      <h2>Kontakt</h2>
      <p>E-Mail: service@nordgross.example</p>
      <h2>Verantwortlich für den Inhalt des Portfolio-Projekts</h2>
      <p>Portfolio-Projekt zur Softwareentwicklung. Der Quellcode ist öffentlich auf GitHub einsehbar; Kontaktangaben stehen im dortigen Profil.</p>
      <h2>Haftung für Inhalte</h2>
      <p>Die Inhalte dieser Demo dienen ausschließlich der Vorführung. Es werden keine Waren verkauft und keine Verträge geschlossen.</p>
    </Prose>
  );
}
