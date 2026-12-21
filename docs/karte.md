# Karte

Geprüft gegen `app/page.tsx` und `server/src/router.ts` am 21. Dezember 2026. Wo diese Datei und der Code voneinander abweichen, gilt der Code.

Stand auf `main`: Personalstamm in Postgres, Post schreiben mit Signatur und Vorlagen, automatische Annahme der Website-Anfragen, Kleinkinder in der Kapazität, Wochenendfenster `10:00–14:00 Uhr` und `15:00–19:00 Uhr`, Gaständerung über `/?buchung=…`, Tagesmappe als fester Stand vom Vortag 15:00. Migrationen `0021` bis `0028`.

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
| Buchungen | `components/booking/booking-lists.tsx`, `new-booking-dialog.tsx`, `booking-detail.tsx` | `GET /api/sections/bookings`, `POST /api/bookings`, `POST /api/bookings/cancel`, `POST /api/bookings/reschedule`, `POST /api/bookings/contact` | `packages/modules/reservations` | Postgres nach der Anmeldung, sonst Fixture |
| Anfragen | `components/booking/booking-requests.tsx`, `intake-rules-dialog.tsx` | `GET /api/buchungen`, `GET/POST /api/buchungen/annahme`, `POST /api/buchungen/annehmen`, `/ablehnen`, `/bearbeitet`, `/loeschen` | `packages/modules/reservations` | Postgres. Schalter und Regeln zur automatischen Annahme |
| Saalplan | `components/booking/table-floor.tsx`, `occupancy-panel.tsx` | dieselben Buchungsrouten | `planSeating` in `@masulino/indoor-play`. Die Reservierung bekommt die Funktion als `planFloor` und importiert das Paket nicht | dieselben Buchungen |
| Tagesmappe | `components/tagesmappe/tagesmappe-app.tsx` | `GET/POST /api/tagesmappe`, Cron `GET /api/cron/tagesmappe` | `packages/modules/reservations` | fester Stand vom Vortag 15:00, sonst die geladenen Buchungen |
| Personal | `components/personal/personal-workspace.tsx` | `GET /api/personal`, `POST /api/personal/state`, `/employees`, `/employees/remove`, `/employees/invite`, `/rules`, `/shifts`, `/punches`, `/restore`. `GET /api/sections/team` nur für die Zahl in der Übersicht | `packages/modules/workforce` | Postgres nach der Anmeldung. Fixture-Modus behält die Dummy-Personen |
| Auswertungen | `components/reports/pos-dashboard.tsx` | `GET /api/sections/reports`, `GET /api/pos/report`, `POST /api/pos/sync`, `GET /api/reservations/span` | `packages/modules/pos`, `packages/modules/reservations` | Postgres |
| Verwaltung | `components/it/it-workspace.tsx`, `it-users.tsx` | `/api/it/*`, `/api/staff/users`, `POST /api/invitations` | `packages/core`, `packages/modules/reservations` | Postgres. Benutzer, Auswertungen, Stammdaten |
| Post | `components/post/post-app.tsx`, `postfach.tsx`, `post-compose.tsx`, `components/it/it-mails.tsx` | `/api/post/*` einschließlich `/compose`, `/signature`, `/templates`. `/api/it/mails` | `packages/modules/mailbox`, `packages/modules/reservations` | Briefe bleiben im IMAP-Postfach. Signatur und Schreibvorlagen liegen in Postgres. Automatische Mails bleiben Mailregeln, auch für Eingang, Verschiebung und Bewerbung. Werbemails und Werbeversand versenden nichts |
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
