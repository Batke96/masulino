# Website → ERP

Die Website ruft diese Routen nur vom PHP-Webserver auf. Der Browser erhält den Schlüssel nicht. Es gibt kein CORS.

| Einstellung | Wert |
| --- | --- |
| Basis | öffentliche ERP-URL, zum Beispiel `https://masulino-rho.vercel.app` |
| Header | `Authorization: Bearer <MASULINO_SITE_KEY>` |
| | `Accept: application/json` |
| | `Content-Type: application/json` (nur bei POST) |

`MASULINO_SITE_KEY` steht nur auf dem ERP und auf dem Website-Server. Ohne Schlüssel antwortet das ERP mit `503` und `{"error":"unavailable"}`. Ein falscher Schlüssel antwortet mit `401` und `{"error":"unauthorized"}`.

Ohne den Schalter auf der Buchungsseite ist eine Anfrage keine bestätigte Reservierung. Personal nimmt sie unter den Staff-Routen `/api/buchungen/...` an. Ist die automatische Annahme an und der Platz frei, nimmt das ERP die Anfrage sofort an. Beim Annehmen entstehen Outbox-Jobs; der Cron `/api/cron/outbox` verschickt die Bestätigung (und später die Erinnerung) per SMTP, sobald `SMTP_*` auf dem Runtime gesetzt ist.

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

`datum` nicht vor heute (Europe/Berlin). `kinder` 3–60. `paket` `comfort` oder `deluxe`. Optional `kleinkinder` 0–60 und `erwachsene` 0–60. Fehlen sie, zählt die Prüfung nur die Kinder. Sind sie gesetzt, zählen Kinder, Kleinkinder und Erwachsene.

```json
{
  "datum": "2026-12-05",
  "closed": false,
  "times": ["10:00–14:00 Uhr", "15:00–19:00 Uhr"]
}
```

Der Strich in den Fenstern ist der Gedankenstrich `–` (U+2013). Liegt Comfort/Deluxe und der Saalplan am Standort, fallen volle Fenster aus `times` heraus. Sonst bleiben die Kalenderfenster.

## Freie Tische und Plätze

```http
GET /api/public/tische?datum=2026-12-05&zeitfenster=10:00–14:00 Uhr
```

`datum` nicht vor heute (Europe/Berlin). `zeitfenster` ist ein Fenster, das der Kalender an diesem Datum anbietet: die Geburtstagsfenster, und montags bis freitags zusätzlich `09:00–13:00 Uhr`. Der Strich ist derselbe Gedankenstrich. Ein anderes Fenster oder ein vergangenes Datum ist `400` und `{"ok":false}`.

```bash
curl -G "$MASULINO_API_URL/api/public/tische" \
  -H "Authorization: Bearer $MASULINO_SITE_KEY" \
  -H "Accept: application/json" \
  --data-urlencode "datum=2026-12-05" \
  --data-urlencode "zeitfenster=10:00–14:00 Uhr"
```

```json
{
  "datum": "2026-12-05",
  "zeitfenster": "10:00–14:00 Uhr",
  "closed": false,
  "freieTische": 12,
  "freiePlaetze": 158,
  "tische": [
    { "tisch": 1, "plaetze": 10 },
    { "tisch": 3, "plaetze": 10 }
  ]
}
```

`tische` ist aufsteigend nach Nummer und nennt nur freie Tische. `plaetze` ist die Sitzzahl des Tisches. `freiePlaetze` ist die Summe. Ein Tisch gilt als ganz belegt, sobald eine bestätigte Reservierung ihn in diesem Fenster hält, einschließlich des bereits gespeicherten Puffers. Eine noch offene Anfrage (`angefragt`) hält keinen Tisch. Am Schließtag ist `closed: true`, die Zahlen sind 0 und `tische` ist leer. Fehlt jeder aktive Saaltisch, antwortet das ERP mit `503`.

## Freie Tische im Monat

```http
GET /api/public/tische/monat?monat=2026-12&art=geburtstag
```

`monat` ist `yyyy-mm`. `art` ist `geburtstag` oder `kita`. Ein anderes Format oder eine andere Art ist `400` und `{"ok":false}`.

Die Antwort nennt jeden Kalendertag von heute (Europe/Berlin) bis zum Monatsende. Liegt der Monat ganz in der Vergangenheit, ist `tage` leer. Ein Schließtag hat `closed: true` und `slots: []`. Ein Tag ohne Angebot für diese Art, zum Beispiel Kita am Samstag, bleibt in `tage` und hat `slots: []`.

```json
{
  "monat": "2026-12",
  "art": "geburtstag",
  "tischeGesamt": 14,
  "tage": [
    {
      "datum": "2026-12-14",
      "closed": false,
      "slots": [
        { "zeitfenster": "10:00–14:00 Uhr", "freieTische": 11 },
        { "zeitfenster": "15:00–19:00 Uhr", "freieTische": 14 }
      ]
    }
  ]
}
```

`freieTische` ist die Anzahl freier Tische in diesem Slot. `tischeGesamt` ist die Zahl der aktiven Saaltische und gilt für jeden Slot. Belegte Tische sind `tischeGesamt - freieTische`. Es gibt keine Einzeltische.

Für `geburtstag` gelten die Geburtstagsfenster des Tages. Wochenende, Feiertage, `24.12.` und `01.01.` haben `10:00–14:00 Uhr` und `15:00–19:00 Uhr`. Wochentag und Ferienwochentag behalten ihr einziges Fenster. Die Buchung sendet dasselbe Fenster an `POST /api/public/geburtstage`.

Für `kita` gibt es montags bis freitags den Slot `09:00–13:00 Uhr`. Samstag und Sonntag haben keinen Slot.

Dieselbe Belegungsregel wie beim einzelnen Tag: nur bestätigte Reservierungen, Puffer schon in der Belegung, offene Anfragen halten keinen Tisch. Fehlt jeder aktive Saaltisch, antwortet das ERP mit `503`.

## Geburtstag speichern

```http
POST /api/public/geburtstage
Idempotency-Key: <UUID>
```

Der Schlüssel im Header ist optional, aber empfohlen. Derselbe Wert bei einem erneuten Absenden derselben Anfrage. Ohne Header gilt ein gleicher JSON-Körper innerhalb von fünf Minuten als Wiederholung.

Körper: deutsches JSON mit `buchung: "geburtstag"`. `kleinkinder`, `nachricht` und `quelle` dürfen fehlen. `kind_alter` darf Zahl oder Ziffernstring sein. `kinder` 3–60. `kleinkinder` 0–60, wenn gesetzt. Kinder, Kleinkinder und Erwachsene zählen zusammen für den Tisch. `summeVorschau` ist die Website-Preisvorschau in Cent (Pflicht, ganzzahlig ≥ 0); sie darf von der Referenzformel in `packages/contracts/src/website-pricing.ts` abweichen. Keine Zahlung. `website` muss `""` sein; ein gefülltes Feld ist der Honeypot.

Erfolg, Schalter aus oder Annahme nicht möglich:

```json
{ "ok": true, "status": "angefragt", "replayed": false }
```

Erfolg, automatische Annahme und freier Platz:

```json
{ "ok": true, "status": "angenommen", "replayed": false, "reference": "MS-1A2B3C4D5E" }
```

Wiederholung: `replayed: true`. Ist die erste Sendung schon angenommen, kommt derselbe `status` und dieselbe `reference`. Honeypot: `ok: true`, nichts gespeichert.

Tisch voll, Schalter aus:

```json
{ "ok": false, "error": "conflict", "times": ["15:00–19:00 Uhr"] }
```

Status `409`. Ist die automatische Annahme an und die Regel „volles Fenster“ auf Anfrage behalten, bleibt ein volles Fenster `status: "angefragt"` ohne `409`. Steht die Regel auf Website ablehnen, antwortet das ERP wieder mit `409`.

Die automatische Annahme gilt für neu eingehende Anfragen. Solange der Schalter Automatisch annehmen an ist, nimmt das ERP freie neue Anfragen sofort an.

Gespeicherte offene Anfragen werden nicht sofort angenommen. Beim Einschalten des Schalters und beim Speichern der Regeln mit „Offene Anfragen mitprüfen“ zeigt das ERP zuerst eine Übersicht, nach Tag: Name, Zeitfenster, Tische und Platzauslastung. Ja nimmt die freien Zeitfenster an. Nein und Schließen behalten die Anfragen. Der Schalter und die gespeicherten Regeln bleiben. Ohne offene Anfragen entfällt die Übersicht.

Das Regelfenster fragt beim Schließen ohne Speichern weiter, ob die Änderungen übernommen werden sollen.

## Kita speichern

```http
POST /api/public/kitas
Idempotency-Key: <UUID>
```

Körper mit `buchung: "kita"`. Erfolg wie beim Geburtstag. Ist die automatische Annahme an, prüft das ERP freie Tische im Fenster `09:00–13:00 Uhr`. Frei wird angenommen. Voll bleibt `angefragt`, außer die Regel „volles Fenster“ steht auf Website ablehnen; dann antwortet das ERP mit `409`.

## Buchung ändern

Annahme und Erinnerung können den Link `/?buchung=<token>` enthalten. Die Seite braucht keinen Staff-Login und keinen `MASULINO_SITE_KEY`. Der Token gilt bis 15:00 Uhr am Vortag (Europe/Berlin). In diesem Fenster ändert die Seite Datum, Fenster, Kinder, Kleinkinder, Erwachsene, Paket Comfort oder Deluxe und die Erwachsenenpauschale einer bestätigten Buchung.

```http
GET /api/public/buchung?token=<token>
```

Antwort unter anderem: `reference`, `version`, `localDate`, `zeitfenster`, `childrenCount`, `toddlerCount`, `adultCount`, `packageCode`, `adultFlatRate`, `editable`, `cutoffLabel`. Unbekannter, abgelaufener oder widerrufener Token: `404` und `{"error":"not_found"}`.

```http
GET /api/public/buchung/zeiten?token=<token>&datum=2026-12-05&kinder=8&kleinkinder=1&erwachsene=10&paket=deluxe
```

`datum`, `kinder` und `paket` (`comfort` oder `deluxe`) sind Pflicht. `kleinkinder` und `erwachsene` fehlen als `0`. Die eigene Buchung zählt bei der freien Zeit nicht mit. Ist die Änderung zu, ist `times` leer.

```http
POST /api/public/buchung
Content-Type: application/json
```

```json
{
  "token": "<token>",
  "expectedVersion": 1,
  "localDate": "2026-12-05",
  "zeitfenster": "15:00–19:00 Uhr",
  "childrenCount": 8,
  "toddlerCount": 1,
  "adultCount": 10,
  "paket": "deluxe",
  "adultFlatRate": false
}
```

Erfolg liefert denselben Stand wie `GET /api/public/buchung`. Nach 15:00 am Vortag: `409` und `{"error":"conflict","reason":"Änderungen sind nur bis 15:00 Uhr am Vortag möglich."}`. Kein freier Tisch: `409` mit dem anderen `reason`. Veraltete `expectedVersion`: `409` und `{"error":"stale"}`.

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
| 503 | `{"error":"unavailable"}` | Schlüssel fehlt, kein aktiver Standort oder kein aktiver Saaltisch |

Die Website muss HTTP-Status und JSON auswerten. Nur der Text `"ok":true` reicht nicht.

## Betrieb

1. Migrationen ab `0014_website_public_intake.sql` bis `0032_mail_sends_worker_read.sql` auf der Neon-Datenbank anwenden.
2. `MASULINO_SITE_KEY` auf Vercel setzen (mindestens 16 Zeichen).
3. Genau ein aktiver Standort in der Datenbank (Intake über `app.lookup_intake_location()`).
4. Für Kapazitätsprüfung: Comfort/Deluxe und Saaltische am Standort.
5. Für den Änderungslink in Annahme und Erinnerung: `BETTER_AUTH_URL` als öffentliche Staff-URL, damit die Mail `https://…/?buchung=…` schreibt.
