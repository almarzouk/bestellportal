import type { Metadata } from "next";
import { Prose } from "@/components/app/prose";

export const metadata: Metadata = { title: "Datenschutz" };

export default function Datenschutz() {
  return (
    <Prose title="Datenschutzhinweise" updated="Dezember 2026">
      <p>
        Wir verarbeiten personenbezogene Daten nur, soweit dies für die Bereitstellung des Bestellportals erforderlich ist (Art. 6 Abs. 1 lit. b DSGVO – Vertrag,
        lit. c – gesetzliche Aufbewahrungspflichten, lit. f – Sicherheit des Systems).
      </p>
      <h2>Welche Daten wir verarbeiten</h2>
      <ul>
        <li>Stammdaten des Unternehmens (Firma, Anschrift, USt-IdNr.)</li>
        <li>Daten der Benutzer (Name, geschäftliche E-Mail, Telefon, Rolle)</li>
        <li>Bestell-, Liefer- und Rechnungsdaten</li>
        <li>Prüfprotokoll sicherheitsrelevanter Aktionen mit gekürzter IP-Adresse (nach 90 Tagen entfernt)</li>
      </ul>
      <h2>Cookies und Tracking</h2>
      <p>
        Das Portal setzt ausschließlich technisch notwendige Cookies für die Anmeldung (httpOnly, Secure, SameSite=Lax). Es gibt keine Analyse- oder
        Werbe-Cookies und keine Einbindung externer Dienste. Schriften werden vom eigenen Server ausgeliefert.
      </p>
      <h2>Speicherdauer</h2>
      <p>
        Rechnungen und Buchungsbelege bewahren wir gemäß § 147 AO und § 257 HGB bis zu zehn Jahre auf. Sitzungs-Token werden nach Ablauf gelöscht, Schlüssel
        für doppelte Anfragen nach sieben Tagen.
      </p>
      <h2>Ihre Rechte</h2>
      <p>
        Sie haben das Recht auf Auskunft (Art. 15), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung (Art. 18), Datenübertragbarkeit (Art. 20) und
        Widerspruch (Art. 21). Im Bereich „Mein Profil“ können Sie Ihre Daten als JSON exportieren und Ihr Konto pseudonymisieren lassen. Gesetzlich
        aufzubewahrende Belege bleiben dabei ohne Personenbezug erhalten.
      </p>
      <h2>Demo-Umgebung</h2>
      <p>Die Demo enthält ausschließlich erfundene Personen und Firmen. Alle Daten werden jede Nacht zurückgesetzt.</p>
    </Prose>
  );
}
