# Website → ERP

Die Website ruft diese Routen nur vom PHP-Webserver auf. Der Browser erhält den Schlüssel nicht. Es gibt kein CORS.

| Einstellung | Wert |
| --- | --- |
| Basis | öffentliche ERP-URL, zum Beispiel `https://masulino-rho.vercel.app` |
| Header | `Authorization: Bearer <MASULINO_SITE_KEY>` |
| | `Accept: application/json` |
| | `Content-Type: application/json` (nur bei POST) |

`MASULINO_SITE_KEY` steht nur auf dem ERP und auf dem Website-Server. Ohne Schlüssel antwortet das ERP mit `503` und `{"error":"unavailable"}`. Ein falscher Schlüssel antwortet mit `401` und `{"error":"unauthorized"}`.

Eine Anfrage ist keine bestätigte Reservierung. Personal nimmt sie unter den Staff-Routen `/api/buchungen/...` an. Beim Annehmen entstehen Outbox-Jobs; der Cron `/api/cron/outbox` verschickt die Bestätigung (und später die Erinnerung) per SMTP, sobald `SMTP_*` auf dem Runtime gesetzt ist.

## Öffnungszeiten

```http
GET /api/public/oeffnungszeiten?von=2026-12-01&bis=2026-12-31
```

`von` und `bis` sind Pflicht, `yyyy-mm-dd`, höchstens 366 Tage.

```json
{
  "days": [
    { "datum": "2026-12-01", "closed": false, "von": "14:00", "bis": "19:00" },
    { "datum": "2026-12-25", "closed": false, "von": "10:00", "bis": "19:00" }
  ]
}
```

Ein Eintrag in `closures` setzt `closed: true` und leert `von`/`bis`. Sonst gelten die Kalenderzeiten aus `packages/contracts/src/schedule.ts`.

## Freie Geburtstagsfenster

```http
GET /api/public/geburtstage/zeiten?datum=2026-12-05&kinder=8&paket=deluxe
```

`datum` nicht vor heute (Europe/Berlin). `kinder` 3–60. `paket` `comfort` oder `deluxe`.

```json
{
  "datum": "2026-12-05",
  "closed": false,
  "times": ["10:00–13:30 Uhr", "11:00–14:30 Uhr", "15:30–19:00 Uhr"]
}
```

Der Strich in den Fenstern ist der Gedankenstrich `–` (U+2013). Liegt Comfort/Deluxe und der Saalplan am Standort, fallen volle Fenster aus `times` heraus. Sonst bleiben die Kalenderfenster.

## Geburtstag speichern

```http
POST /api/public/geburtstage
Idempotency-Key: <UUID>
```

Der Schlüssel im Header ist optional, aber empfohlen. Derselbe Wert bei einem erneuten Absenden derselben Anfrage. Ohne Header gilt ein gleicher JSON-Körper innerhalb von fünf Minuten als Wiederholung.

Körper: deutsches JSON mit `buchung: "geburtstag"`. `kleinkinder`, `nachricht` und `quelle` dürfen fehlen. `kind_alter` darf Zahl oder Ziffernstring sein. `kinder` 3–60. `summeVorschau` ist die Website-Preisvorschau in Cent (Pflicht, ganzzahlig ≥ 0); sie darf von der Referenzformel in `packages/contracts/src/website-pricing.ts` abweichen. Keine Zahlung. `website` muss `""` sein; ein gefülltes Feld ist der Honeypot.

Erfolg:

```json
{ "ok": true, "status": "angefragt", "replayed": false }
```

Wiederholung: `replayed: true`. Honeypot: `ok: true`, nichts gespeichert.

Tisch voll:

```json
{ "ok": false, "error": "conflict", "times": ["15:30–19:00 Uhr"] }
```

Status `409`.

## Kita speichern

```http
POST /api/public/kitas
Idempotency-Key: <UUID>
```

Körper mit `buchung: "kita"`. Erfolg wie beim Geburtstag mit `status: "angefragt"`.

## Bewerbung speichern

```http
POST /api/public/bewerbungen
Idempotency-Key: <UUID>
```

Körper mit `kind: "bewerbung"`. Erfolg:

```json
{ "ok": true, "status": "eingegangen", "replayed": false }
```

## Fehler

| Status | Körper | Bedeutung |
| --- | --- | --- |
| 400 | `{"ok":false}` | Validierung |
| 400 | `{"error":"idempotency_mismatch"}` | Derselbe Key, anderer Inhalt |
| 401 | `{"error":"unauthorized"}` | Schlüssel falsch |
| 409 | `{"ok":false,"error":"conflict","times":[…]}` | Fenster nicht frei |
| 429 | `{"error":"rate_limited"}` | Zu viele Aufrufe |
| 503 | `{"error":"unavailable"}` | Schlüssel fehlt oder kein aktiver Standort |

Die Website muss HTTP-Status und JSON auswerten. Nur der Text `"ok":true` reicht nicht.

## Betrieb

1. Migration `0014_website_public_intake.sql` auf der Neon-Datenbank anwenden.
2. `MASULINO_SITE_KEY` auf Vercel setzen (mindestens 16 Zeichen).
3. Genau ein aktiver Standort in der Datenbank (Intake über `app.lookup_intake_location()`).
4. Für Kapazitätsprüfung: Comfort/Deluxe und Saaltische am Standort.
