# Karte

Geprüft gegen `app/page.tsx` und `server/src/router.ts` am 28. Dezember 2026. Wo diese Datei und der Code voneinander abweichen, gilt der Code.

Stand auf `main`: Personalstamm in Postgres, Post schreiben mit Signatur und Vorlagen, Postfach mit Gelesen, Entfernen und Zählung, lokales Dummy-Postfach ohne Zugangsdaten, automatische Annahme der Website-Anfragen mit Zeitfenster-Texten, Kleinkinder in der Kapazität, Wochenendfenster `10:00–14:00 Uhr` und `15:00–19:00 Uhr`, Gaständerung über `/?buchung=…`, Tagesmappe als fester Stand vom Vortag 15:00. Migrationen `0021` bis `0032`.

```mermaid
flowchart LR
  browser[Browser] --> page[app/page.tsx]
  page --> booking[components/booking]
  page --> it[components/it]
  page --> personal[components/personal]
  page --> apiRoute[app/api]
  apiRoute --> server[server/router]
  server --> packages[packages/modules]
```

`app/api/[[...slug]]/route.ts` reicht jeden Aufruf an `server/` weiter. Angemeldete Flächen lesen Postgres, wenn `pnpm dev:workspace` läuft. Ohne diese API bleiben die Fixture-Sätze in `app/page.tsx`.

| Fläche | UI | Route | Modul | Quelle |
| --- | --- | --- | --- | --- |
| Buchungen | `components/booking/booking-lists.tsx`, `new-booking-dialog.tsx`, `booking-detail.tsx` | `GET /api/sections/bookings`, `GET /api/buchungen/mail`, `POST /api/bookings`, `POST /api/bookings/cancel`, `POST /api/bookings/reschedule`, `POST /api/bookings/contact` | `packages/modules/reservations` | Postgres nach der Anmeldung, sonst Fixture. Nach SMTP-Erfolg steht der Versand in `mail_sends`; die Liste zeigt die Art, ein Klick bildet die Mail aus Vorlage und gespeichertem Payload nach |
| Anfragen | `components/booking/booking-requests.tsx`, `intake-rules-dialog.tsx`, `intake-preview-dialog.tsx` | `GET /api/buchungen`, `GET /api/buchungen/mail`, `GET/POST /api/buchungen/annahme`, `GET /api/buchungen/annahme/vorschau`, `POST /api/buchungen/annahme/offene`, `POST /api/buchungen/annehmen`, `/ablehnen`, `/bearbeitet`, `/loeschen` | `packages/modules/reservations` | Postgres. Schalter und Regeln zur automatischen Annahme. Die Fläche nennt die Blöcke Zeitfenster. Das Regelfenster erklärt volle Zeitfenster und offene Anfragen. Gespeicherte Anfragen werden erst nach der Übersicht und Ja zu Buchungen. Ablehnung und Eingang hängen an der Anfrage, die Annahme an der entstandenen Buchung |
| Saalplan | `components/booking/table-floor.tsx`, `occupancy-panel.tsx` | dieselben Buchungsrouten | `planSeating` in `@masulino/indoor-play`. Die Reservierung bekommt die Funktion als `planFloor` und importiert das Paket nicht. An Tagen mit Morgen- und Abendfenster setzt der Plan zuerst alle Gäste und meidet danach Tische, die im anderen Fenster schon belegt sind | dieselben Buchungen |
| Tagesmappe | `components/tagesmappe/tagesmappe-app.tsx` | `GET/POST /api/tagesmappe`, Cron `GET /api/cron/tagesmappe` | `packages/modules/reservations` | fester Stand vom Vortag 15:00, sonst die geladenen Buchungen |
| Personal | `components/personal/personal-workspace.tsx` | `GET /api/personal`, `POST /api/personal/state`, `/employees`, `/employees/remove`, `/employees/invite`, `/rules`, `/shifts`, `/punches`, `/restore`. `GET /api/sections/team` nur für die Zahl in der Übersicht | `packages/modules/workforce` | Postgres nach der Anmeldung. Fixture-Modus behält die Dummy-Personen |
| Auswertungen | `components/reports/pos-dashboard.tsx` | `GET /api/sections/reports`, `GET /api/pos/report`, `POST /api/pos/sync`, `GET /api/reservations/span` | `packages/modules/pos`, `packages/modules/reservations` | Postgres |
| Verwaltung | `components/it/it-workspace.tsx`, `it-users.tsx` | `/api/it/*`, `/api/staff/users`, `POST /api/invitations` | `packages/core`, `packages/modules/reservations` | Postgres. Benutzer, Auswertungen, Stammdaten |
| Post | `components/post/post-app.tsx`, `postfach.tsx`, `post-compose.tsx`, `post-promo.tsx`, `components/it/it-mails.tsx` | `/api/post/*` einschließlich `/compose`, `/signature`, `/templates`, `/promo`, `/assets`, `/messages/:uid/seen`, `/messages/:uid/delete`. `/api/it/mails`, `/api/it/mails/preview` | `packages/modules/mailbox`, `packages/modules/reservations` | Briefe bleiben im IMAP-Postfach. Ohne `SMTP_USER` und `SMTP_PASS` zeigt der lokale Betrieb Dummy-Briefe im Speicher; Produktion bleibt geschlossen. Die Liste lädt seitenweise und nennt Gesamtzahl und ungelesene Briefe. Gelesen und Ungelesen setzt das Flag am Brief. Entfernen legt den Brief in den Papierkorb; im Papierkorb löscht es ihn. Ein Brief lässt sich auf einen Ordner ziehen. Signatur, Schreibvorlagen und hochgeladene Bilder liegen in Postgres. Automatische Mails bleiben Mailregeln und gehen als HTML mit Klartext hinaus. Die Annahme hat je eine Regel für Comfort, Deluxe und Kita. Nach erfolgreichem SMTP bleibt ein unveränderlicher Nachweis in `mail_sends`, ohne gespeicherte HTML-Datei. Bilder liegen in Postgres. Werbeversand versendet nichts |
| Kunden | `app/page.tsx` | `GET /api/sections/families` | — | Postgres, sonst die Fixture-Familien |
| Kampagnen | `app/page.tsx` | `GET /api/sections/campaigns` | — | Vorschau. Freigabe schreibt keinen Versand |
| Kasse | `app/page.tsx`, Ansicht `tickets` | — | — | Fixture. Die Beschriftung ist Demo-Kasse |
| Bistro | `app/page.tsx`, Ansicht `bistro` | — | — | Fixture |
| Betrieb | `app/page.tsx`, Ansicht `betrieb` | — | — | leer, keine Checklisten angebunden |
| Website | keine Staff-Fläche | `GET /api/public/oeffnungszeiten`, `/tische`, `/geburtstage/zeiten`, `POST /api/public/geburtstage`, `/kitas`, `/bewerbungen` | `packages/modules/reservations` | Postgres. Vertrag in `docs/website-api.md` |
| Gaständerung | `components/booking/guest-edit.tsx` | Seite `/?buchung=…`. `GET /api/public/buchung`, `/zeiten`, `POST /api/public/buchung` | `packages/modules/reservations` | Link aus Annahme und Erinnerung, ohne Staff-Login und ohne Website-Schlüssel. Änderbar bis 15:00 am Vortag |
| Feedback | `components/feedback/feedback-widget.tsx` | `POST /api/feedback` | — | legt eine Meldung an, wenn das Token gesetzt ist |

## Wurzel

Quellordner: `app` (Hülle), `components` (Flächen), `lib` (Browser-Helfer), `packages` (Fachregeln ohne React), `server` (API), `docs`, `scripts`, `public`, `build` (Vite-Plugins, die `vite.config.ts` importiert).

Werkzeugdateien bleiben im Root, weil Next, Vite, pnpm, TypeScript, ESLint und Vercel sie dort lesen: `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.npmrc`, `tsconfig.json`, `tsconfig.base.json`, `next.config.ts`, `vite.config.ts`, `vitest.config.ts`, `eslint.config.mjs`, `postcss.config.mjs`, `components.json`, `vercel.json`, `.env.example`.

Ausgaben und keine Quelle: `node_modules`, `dist`, `.next`, `.wrangler`, `.vinext`, `.data`, `.sites-runtime`, `tsconfig.tsbuildinfo`.

## Wo die Regel lebt

Reservierung, Anfragen und der Website-Eingang rechnen in `packages/modules/reservations`. Die Sitztypen stehen in `@masulino/contracts`. `planSeating` rechnet in `@masulino/indoor-play` und bleibt eine andere Rechnung als `allocate` in demselben Paket. Der Server reicht `planSeating` als `planFloor` in die Reservierung. `allocate` verteilt Ressourcen nach Kapazität und wird nicht mit dem Saalplan zusammengelegt.

Der Dienstplan auf der Fläche rechnet in `lib/personal`. Lesen und Schreiben liegen in `packages/modules/workforce` am Personalstamm `workforce_employees`. Die älteren Tabellen an `principal_id` bleiben für die Übersichtszahl. Ohne Login zeigt der Fixture-Modus weiter die Dummy-Personen.

Auswertungen zeichnen in `lib/reports`. Die Zahlen kommen aus `packages/modules/pos` und `packages/modules/reservations`. Anzeigehelfer für Zeitraum und Kennzahlen bleiben in `lib/booking`.

Das Postfach liest und schreibt IMAP in `packages/modules/mailbox`. Ohne Zugangsdaten nutzt der lokale Betrieb dasselbe Modul mit Dummy-Briefen im Speicher und versendet nichts. Produktion ohne Zugangsdaten bleibt geschlossen. Die Liste nimmt `SELECT exists`, wenn `STATUS` eine andere Briefzahl meldet. Entfernen außerhalb des Papierkorbs verschiebt den Brief dorthin. Im Papierkorb und in seinen Unterordnern löscht es den Brief.
