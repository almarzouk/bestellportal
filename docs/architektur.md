# Architektur

```
Browser ──HTTPS──▶ Caddy ──/api/*──▶ API (Express 5, Node 22) ──▶ PostgreSQL 16
                        └──── * ───▶ Web (Next.js 15, App Router)
                                     API ──Webhooks──▶ ERP (Simulation)
                                     ERP ──REST + API-Schlüssel──▶ API
```

## API (`api/`)

- **Express 5 + TypeScript (strict)**, Validierung mit **zod v4**; jede Route wird über einen
  Helfer `route()` registriert, der Zugriffsregel, Schemas und OpenAPI-Beschreibung bündelt.
- **Drizzle ORM** mit SQL-Migrationen in `api/drizzle`. Geldbeträge immer in Cent (Integer).
- **Authentifizierung:** Argon2id-Passwörter, JWT in httpOnly-Cookies (`bp_at` 15 min,
  `bp_rt` 30 Tage, rotierend), Kontosperre nach Fehlversuchen, Rate-Limit für Fehlversuche je IP.
- **Mandantentrennung:** Kunden sehen nur Daten ihrer Firma, der Außendienst nur zugeordnete
  Kunden (`assertCompanyAccess`). Im Kundenportal liefern Datensätze fremder Firmen 404 statt 403, damit sich nichts erraten lässt.
- **Fehler** im Format RFC 9457 (`application/problem+json`, `type: urn:bestellportal:problem:<code>`).
- **Idempotenz:** Bestellungen und Angebotsannahmen verlangen einen `Idempotency-Key`.
- **CSRF:** SameSite=Lax-Cookies plus Prüfung des `Origin`-Headers bei schreibenden Anfragen.
- **Demo-Modus:** Demo-Konten tragen ein Kennzeichen im Token; jede schreibende Route antwortet
  dann mit 403 `demo-read-only`. Jede Nacht um 03:00 (Europe/Berlin) werden die Daten neu erzeugt.
- **Hintergrundjobs** (Webhooks, Erinnerungen an verlassene Warenkörbe, Demo-Reset) laufen mit
  BullMQ, wenn `REDIS_URL` gesetzt ist, sonst im API-Prozess.

## Preisfindung

Feste Rangfolge: **Vertragspreis → Kundenpreis → Staffelpreis** (wenn günstiger als die Liste)
**→ Listenpreis**. Eine laufende Aktion gilt, wenn sie günstiger ist. Die Herkunft wird je Position
gespeichert und im Portal angezeigt; *Intern → Preise → Preis prüfen* erklärt jede Entscheidung.

## Bestellablauf

```
Warenkorb → Kasse → [Freigabe?] → [Kreditprüfung / Vorkasse] → eingegangen → bestätigt
          → (teil)versandt → zugestellt; Rechnung je Lieferung, Retouren mit Gutschrift
```

Freigaberegeln je Kunde (Bestelllimit je Person, Wert ab X €, Kostenstellen-Budget) mit
Vier-Augen-Prinzip: Niemand kann eine eigene Bestellung freigeben.

## Web (`frontend/`)

Next.js 15 (App Router), React 19, Tailwind CSS 4, Radix-Komponenten, TanStack Query.
Drei Bereiche mit eigener Navigation: **Portal** (Kunden), **Intern** (Innendienst und Admin),
**Außendienst** (mobil, als PWA installierbar). Listen- und Tab-Zustand stehen in der URL.
