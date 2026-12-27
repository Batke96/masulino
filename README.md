# Masulino UI prototype

The editable source of the Masulino staff workspace: a German-language ERP concept for an indoor children's playground. `AGENTS.md` is the entry point for agents. The current map is `docs/karte.md`.

## Run locally

Prerequisites: Node.js **22.13.0 or newer**, and **pnpm 11.25.0** (the version declared in `package.json`). The existing project requires network access to the package registry for the first installation. Keep the supplied lockfile.

If pnpm is missing, install the pinned version using your Node installation:

```sh
npm install --global pnpm@11.25.0
```

From the extracted `masulino-source` directory:

```sh
pnpm install --frozen-lockfile
pnpm dev:workspace
```

Open the local URL printed by the development server, normally `http://localhost:5173`. Copy `.env.example` to `.env` before the first run. The first screen is the staff login.

| Email | Password | What opens after login |
| --- | --- | --- |
| `user@example.test` | `password` | The only local account. It receives every staff role and every module, so Übersicht, Buchungen, Personal, Auswertungen, Kunden & Marketing, Betrieb, Gastro & Lager, Post and Verwaltung are visible. Post reads the live mailbox when `SMTP_USER` and `SMTP_PASS` are set. Without those values the local workplace shows dummy letters in memory and sends nothing. Production without those values keeps the Postfach closed. Tagesmappe, Familien and Kampagnen stay inside those sections. |

`pnpm dev:workspace` creates this account in the embedded database only and removes any older `@example.test` logins there. `pnpm db:seed` refuses to run when `NODE_ENV=production` and refuses any database that is not on `127.0.0.1` or `localhost`.

https://masulino-rho.vercel.app uses the bootstrapped Inhaber, not this local login. An optional public demo for an empty database is a separate command in `docs/deploy.md`. Do not run it against a database that already has real guests or an owner. A real deployment still starts with one Inhaber, who opens IT → Benutzer and creates later accounts. The password is shown once. IT cannot create or remove an Inhaber.

Inhaber, IT, Leiter, and Mitarbeiter sign in with email and password and open the workplace that role allows. Inhaber and IT see the whole workplace. Leiter and Mitarbeiter see Buchungen and the Tagesmappe. The second factor stays in the code and stays off, including a production deploy, until `MASULINO_REQUIRE_MFA=1`. An authenticator enrolled earlier does not ask for a code while it is off. Synthetic staff enrollment is cleared, so IT and Inhaber are not left on a code or a backup code. `user@example.test` is also an owner and uses the same password sign-in.

`pnpm dev:workspace` starts Postgres, applies migrations, seeds synthetic tenants, and starts the API and the UI. If Postgres is already running, it is reused.

`pnpm dev` is only the UI. It still shows the login and proxies `/api` to `127.0.0.1:8787`, so `pnpm db:up` and `pnpm dev:api` must already be running. `VITE_MASULINO_FIXTURES=1 pnpm dev` keeps the original fixture walkthrough with no login.

Signed-in sections follow the role. The local developer account may open every section. Buchungen, Geburtstage, Familien, Team, Auswertungen, Kampagnen and Portal notices load from Postgres. The separate till screen, the assistant and weather campaigns stay out of the menu. Campaign approve/send writes a local preview only.

Useful commands:

```sh
pnpm exec tsc --noEmit
pnpm boundaries
pnpm test
pnpm test:integration
pnpm build
pnpm start
```

`pnpm start` previews the built Cloudflare Worker locally; it is not a deployment command. It prints its own local URL. Use `pnpm dev` for ordinary editing.

A clean checkout automatically uses the portable development/build path. Do not copy `.sites-runtime`, `node_modules`, `.wrangler`, or build output from the original hosted workspace. `pnpm run install:ci` is also portable in this export and runs the same frozen pnpm install.

## What is in the code

Surfaces, routes, packages, and where each rule lives are in `docs/karte.md`.

## Website API

The live German intake for the public website is documented in `docs/website-api.md`: opening hours, free birthday windows, and POST for birthday, kita, and job applications. Without the auto-accept switch, staff accept a request before it becomes a reservation. With the switch on, a free window is accepted at once. The rules sit next to the switch. Stored open requests stay until staff accept them, unless the saved rule also checks open requests. A confirmation or reminder mail can include `/?buchung=…` so the guest can change a confirmed booking until 15:00 the day before. The previous English contract is in `docs/archiv/birthday-form.md`. Those paths are not mounted.

## What is simulated

The screens are implemented in React. The sample bookings, families, staff, metrics, weather and notifications are fixtures. The chatbot returns prepared, keyword-selected responses. Approvals and reminders change in-memory client state only; reload resets the demo. No email, push, or card payment is sent. The live website intake is documented in `docs/website-api.md`.

The full architecture from the earlier planning conversation was unavailable when this prototype was created. The visible project context included booking access, customer accounts and loyalty points. Other modules and numerical thresholds are design proposals, not confirmed business requirements.

## Recommended development path

1. Preserve this snapshot and capture desktop/mobile reference screenshots locally.
2. Refactor the existing UI into components and feature modules, preserving its appearance and interactions.
3. Move fixtures and simulated operations behind typed service interfaces.
4. Confirm the ERP's backend and frontend architecture, then connect one real workflow at a time.
5. Enforce permissions, capacity, contact eligibility, approval state and audit history on the server before enabling external actions.

Keep this runtime initially to make the first iteration reproducible. The dependency set pins `vinext` to `1.0.0-beta.5`. For the production ERP, review that choice separately against the agreed architecture; the UI components and styling can be ported to another React setup without redesigning the screens. Do not mix a framework migration, visual redesign and backend integration into the first change.

Upstream runtime documentation: https://github.com/cloudflare/vinext . Consult documentation for the pinned version before applying instructions from newer releases.
