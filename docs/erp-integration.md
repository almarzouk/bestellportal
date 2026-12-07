# ERP-Anbindung

BestellPortal tauscht Daten mit einer Warenwirtschaft (ERP) über drei Wege aus. Im Projekt
läuft eine **ERP-Simulation** (`api/src/erp-mock/server.ts`, Port 4311), die alle drei nutzt.

## 1. REST-API mit API-Schlüssel

Schlüssel legt ein Admin unter *Intern → ERP und Schnittstellen → API-Schlüssel* an. Der Klartext
(`bpk_…`) wird nur einmal angezeigt; gespeichert wird nur ein SHA-256-Hash.

```
Authorization: Bearer bpk_…
```

| Methode | Pfad | Bereich | Zweck |
| --- | --- | --- | --- |
| GET | `/api/v1/erp/orders` | `orders:read` | Eingereichte, noch nicht übernommene Bestellungen |
| POST | `/api/v1/erp/orders/:id/ack` | `orders:write` | Übernahme bestätigen, optional Auftragsbestätigung |
| PUT | `/api/v1/erp/stock` | `stock:write` | Lagerbestände (bis 1.000 Artikel je Aufruf) |
| PUT | `/api/v1/erp/prices` | `prices:write` | Listenpreise |

Die vollständige Beschreibung (OpenAPI 3.1) liegt unter `/api/v1/openapi.json` (im Repository: `api/openapi.json`).
Ein Schlüssel öffnet ausschließlich die ERP-Endpunkte, niemals Kundendaten oder Admin-Funktionen.

## 2. Webhooks

Ereignisse: `order.created`, `order.approved`, `order.confirmed`, `order.shipped`,
`order.cancelled`, `quote.accepted`, `return.approved`, `invoice.created`.

Jede Zustellung ist signiert wie bei Stripe:

```
X-BestellPortal-Signature: t=<unix-zeit>,v1=<hex(HMAC-SHA256(secret, "<t>.<body>"))>
X-BestellPortal-Event: order.created
X-BestellPortal-Delivery: <uuid>
```

Empfänger prüfen die Signatur über die **rohen** Bytes des Bodys und lehnen Zeitstempel älter als
5 Minuten ab (Replay-Schutz). Fehlgeschlagene Zustellungen werden bis zu sechsmal mit wachsendem
Abstand wiederholt und lassen sich im Zustellprotokoll erneut senden. In Produktion werden nur
HTTPS-Ziele mit öffentlicher Adresse beliefert (Schutz vor SSRF).

## 3. CSV-Import

Für einmalige Massenänderungen ohne ERP: *Intern → ERP und Schnittstellen → Importe*.

| Art | Spalten (Semikolon) |
| --- | --- |
| Bestände | `sku;onHand;restockDate` |
| Preise | `sku;priceCents` |
| Produkte | siehe Vorlage im Import-Dialog |

Fehlerhafte Zeilen werden übersprungen und mit Zeilennummer und Grund aufgelistet.

## ERP-Simulation lokal

```bash
cd api && npm run erp-mock
```

`GET http://127.0.0.1:4311/log` zeigt die empfangenen Webhooks und Bestellungen.
