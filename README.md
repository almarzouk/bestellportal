# BestellPortal

**B2B-Bestellportal für den Gastronomie-Großhandel.** Geschäftskunden bestellen rund um die Uhr zu
ihren eigenen Konditionen, der Innendienst steuert Aufträge, Versand und Preise, der Außendienst
erfasst Bestellungen beim Kunden vor Ort, und das ERP ist per REST-API und signierten Webhooks angebunden.

> Portfolio-Projekt. Der Großhändler „Nordgroß Gastrobedarf“, alle Kunden, Personen und Daten sind frei erfunden.

**Live-Demo:** https://bestellportal.82-29-179-157.sslip.io · Ein-Klick-Anmeldung für jede Rolle,
schreibgeschützt, jede Nacht zurückgesetzt. Zugänge: [DEMO_USERS.md](DEMO_USERS.md).

*English summary at the end.*

![Kundenportal](docs/screenshots/portal.png)

## Funktionen

| Bereich | Was BestellPortal kann |
| --- | --- |
| Katalog | 1.100+ Artikel mit Varianten, Gebinden und Mindestmengen, Filter nach Kategorie, Marke und Merkmalen, Volltextsuche, Datenblätter, Verfügbarkeit mit nächstem Wareneingang |
| Preise | Kundenindividuell: Preisliste, Staffel-, Kunden- und Vertragspreise, befristete Aktionen; feste Rangfolge Vertrag → Kundenpreis → Staffel → Liste, eine Aktion gilt, wenn sie günstiger ist; die Herkunft steht an jeder Position |
| Bestellen | Warenkorb, Schnellbestellung per Artikelnummer oder CSV, Bestelllisten, Wunschliefertermin, Kostenstellen, Rechnung oder Vorkasse, Idempotenz gegen Doppelbestellungen |
| Freigaben | Regeln je Kunde (Bestelllimit je Person, Wert ab X €, Budget je Kostenstelle) mit Vier-Augen-Prinzip |
| Kreditrahmen | Prüfung bei jeder Bestellung, Kreditsperre mit begründeter Freigabe durch den Innendienst, Kontoauszug im Portal |
| Belege | Lieferscheine, Rechnungen als PDF und **XRechnung** (UBL), Retouren mit Gutschrift, Kennzeichnung überfälliger Rechnungen |
| Angebote | Anfrage aus dem Portal, Angebot durch Innen- oder Außendienst, Annahme mit einem Klick |
| Innendienst | Auftragseingang, Versand mit Teillieferungen und Rückständen, Kundenakte, Konditionen, Bestellung im Namen des Kunden, Berichte mit CSV-Export |
| Außendienst | Mobile App (PWA): eigene Kunden, Besuchsberichte mit Wiedervorlage, Bestellerfassung vor Ort, Angebote |
| ERP | REST-API mit API-Schlüsseln und Bereichen, signierte Webhooks mit Wiederholung, CSV-Importe, ERP-Simulation im Projekt |
| Datenschutz | Datenauskunft als JSON, Kontolöschung, Prüfprotokoll, keine Tracker, Schriften vom eigenen Server |

**Rollen:** Einkäufer · Freigeber · Kundenadmin · Innendienst · Außendienst · Admin

| | |
| --- | --- |
| ![Innendienst](docs/screenshots/intern.png) | ![Berichte](docs/screenshots/intern-berichte.png) |
| ![Katalog](docs/screenshots/portal-katalog.png) | ![Warenkorb](docs/screenshots/portal-warenkorb.png) |

<p>
  <img src="docs/screenshots/aussendienst-mobil.png" alt="Außendienst auf dem Handy" width="260">
  <img src="docs/screenshots/portal-katalog-mobil.png" alt="Katalog auf dem Handy" width="260">
  <img src="docs/screenshots/login.png" alt="Anmeldung mit Demo-Rollen" width="420">
</p>

## Technik

| Schicht | Werkzeuge |
| --- | --- |
| API | Node.js 22, Express 5, TypeScript (strict), zod v4 mit OpenAPI 3.1, Drizzle ORM, PostgreSQL 16, Argon2id, JWT in httpOnly-Cookies, pino, PDFKit, BullMQ (optional) |
| Web | Next.js 15 (App Router), React 19, Tailwind CSS 4, Radix UI, TanStack Query, react-hook-form |
| Qualität | Vitest (88 Unit- und Integrationstests gegen echtes PostgreSQL), Playwright (Kaufablauf, Zugriffsschutz, Vier-Augen-Prinzip, Demo-Schreibschutz) mit axe-Prüfung auf WCAG 2.1 AA, ESLint, Prettier, gitleaks |
| Betrieb | Docker (nicht-root, read-only), GitHub Actions, Caddy mit automatischem HTTPS, tägliche Datenbanksicherung |

Details: [Architektur](docs/architektur.md) · [ERP-Anbindung](docs/erp-integration.md) · OpenAPI 3.1: `/api/v1/openapi.json`.

## Lokal starten

Mit Docker:

```bash
cp .env.compose.example .env   # Platzhalter ausfüllen
docker compose up --build
docker compose run --rm api node dist/seed/run.js
```

Ohne Docker (Node 22, PostgreSQL läuft lokal oder eingebettet über `npm run db:local`):

```bash
cd api && cp .env.example .env   # Platzhalter in .env ausfüllen
cd api && npm ci && npm run db:migrate && npm run db:seed && npm run dev
cd frontend && npm ci && npm run dev
```

Web: http://localhost:3310 · API (OpenAPI): http://localhost:4310/api/v1/openapi.json · ERP-Simulation: `cd api && npm run erp-mock`

## Tests

```bash
make test        # API: Lint, Typen, Unit- und Integrationstests
make e2e         # Playwright gegen laufende Dienste (E2E_PASSWORD = SEED_STAFF_PASSWORD)
```

## Sicherheit

- Strikte Mandantentrennung, getestet: fremde Bestellungen, Rechnungen und Kunden sind nicht abrufbar
- Demo-Konten sind im Backend schreibgeschützt (403 `demo-read-only`), nicht nur in der Oberfläche
- Rate-Limit für Fehlversuche, Kontosperre, rotierende Refresh-Tokens, Origin-Prüfung gegen CSRF
- Content-Security-Policy, HSTS, keine Bildoptimierung auf dem Server, Webhooks nur an öffentliche HTTPS-Ziele
- CSV-Exporte sind gegen Formel-Injektion geschützt; Produktion startet nicht mit Beispielgeheimnissen

---

## English summary

BestellPortal is a B2B ordering portal for a (fictional) German food-service wholesaler. Business
customers order at their negotiated prices (price lists, tier, customer, contract and promotional
prices; fixed precedence, promotions apply when cheaper), with approval rules, cost-centre budgets and credit limits.
Inside sales handle order intake, partial shipments, backorders, invoices (PDF and XRechnung),
returns and quotes; field sales use a mobile PWA for visits and on-site orders. An ERP connects
via scoped API keys, HMAC-signed webhooks with retries, and CSV imports. Stack: Express 5 +
TypeScript + Drizzle + PostgreSQL, Next.js 15 + React 19 + Tailwind 4. Tested with Vitest against
real PostgreSQL and Playwright with axe accessibility checks. The live demo uses read-only accounts
for every role and resets nightly.
