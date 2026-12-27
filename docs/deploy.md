# Deploying Masulino

The staff UI and the Node API deploy together. Vercel must not use its Next.js builder: Vinext does not write `.next/routes-manifest.json`. `vercel.json` sets `"framework": null`. When `VERCEL=1`, the Vite build adds Nitro’s Vercel preset and writes the Build Output API to `.vercel/output`. The function region in that output is `fra1`. A local `pnpm build` still uses the Cloudflare plugin and does not call Nitro.

The system of record is Postgres. The Node router in `server/` is the only code that may open it. Vercel hosts that router and can cron it. It is not the user directory and not the role system.

Nothing in this repository publishes itself. The steps below are the ones that need accounts, secrets, and business decisions from you.

## What you need to provide

| Item | Why |
| --- | --- |
| A private Git remote | This export has no hosting identity. Push the repository yourself. |
| Neon Postgres in the EU, close to Frankfurt | Four connection strings, one per role. The migration URL is the direct endpoint. The other three use the pooled endpoint. |
| Role passwords | `masulino_app`, `masulino_auth`, and `masulino_worker` are `LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`. The app role must not own the tables. Create them from `scripts/roles.ts` and store only the URLs. |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32`. Rotating it invalidates sessions and TOTP secrets. |
| `CRON_SECRET` | At least 16 characters from a generator. Vercel cron sends it as `Authorization: Bearer`. |
| `BETTER_AUTH_URL` | The public origin of the staff UI, for example `https://staff.example.tld`. Auth cookies are set for that origin. |
| Vercel project | Connect the Git branch that contains `vercel.json`. Leave the framework preset unset so the file’s `"framework": null` is used. The build command stays `pnpm run build`. Do not set an output directory; Nitro writes `.vercel/output`. Set the function region to `fra1` if the dashboard overrides the file. Do not put `DATABASE_URL_MIGRATE` on the runtime. |
| First owner | Public sign-up is disabled. Bootstrap one owner against the EU database. That Inhaber then creates IT and every later account under IT → Benutzer. Do not run `pnpm db:seed` against Neon. The public demo command below is only for an empty database. |

Apply every file in `packages/database/migrations/` with the direct migration URL before the first request, currently through `0032_mail_sends_worker_read.sql`. `pnpm db:migrate` applies the missing files in order. Run the integration tests against the `masulino_app` role on that database so row-level security is proven there, not only on a laptop.

## Runtime variables

Set these on the API, not in the browser bundle:

- `DATABASE_URL`
- `DATABASE_URL_AUTH`
- `DATABASE_URL_WORKER`
- `BETTER_AUTH_SECRET`
- `BETTER_AUTH_URL`
- `CRON_SECRET`
- `MASULINO_SITE_KEY` (website server only; at least 16 characters. Public intake and opening-hours routes send it as `Authorization: Bearer`. Without it those routes answer `503 unavailable`. The contract is in `docs/website-api.md`.)
- `MASULINO_PUBLIC_VENUE_SLUG` (optional published venue slug for older public helpers; intake uses the single active location)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (and optional `SMTP_FROM_NAME`, `SMTP_SECURE=1` for port 465). Used by the outbox to send booking mail, and by Post to send and reply. For info@masulino.de the host is `smtp.ionos.de`, port `465`, `SMTP_SECURE=1`. The password stays in this environment, not in Neon. Apply `0018_mail_rules.sql` so edited templates are stored.
- `IMAP_HOST` and `IMAP_PORT` are optional. Post reads the same mailbox with `SMTP_USER` and `SMTP_PASS`. The defaults are `imap.ionos.de` and `993`. Letters are not stored in Postgres. Production without `SMTP_USER` and `SMTP_PASS` keeps the Postfach closed. If IMAP is missing, booking mail is unchanged and the Postfach says the mailbox is unreachable.
- `GITHUB_FEEDBACK_TOKEN` (a GitHub token with Issues: Read and write on this repository. Senden creates the issue on the server and does not open GitHub. `GH_TOKEN` or `GITHUB_TOKEN` is used when this one is unset. With no token the request is refused. Vercel only applies a new value on the next Production deploy.)
- `GITHUB_FEEDBACK_REPO` (optional `owner/name`. Defaults to `Batke96/masulino`.)
- `NODE_ENV=production`

Leave `MASULINO_DEV_SESSION` unset. Production refuses that bypass. Leave `DATABASE_URL_MIGRATE` off the runtime.

Leave `MASULINO_REQUIRE_MFA` unset. Password sign-in is the default for every role, including a production deploy and including people who already enrolled an authenticator. Set `MASULINO_REQUIRE_MFA=1` only when that deployment should ask for a second factor again. `0` is the same as unset.

The UI build does not need a database URL. Signed-in requests call `/api` on the same origin, and the Vercel function runs the Node router for that path. `VITE_MASULINO_FIXTURES` must not be set in production; that flag skips login and shows the demonstration.

`BETTER_AUTH_URL` has to be the origin staff open in the browser, including the `https://` scheme. Preview hostnames are accepted as extra trusted origins from `VERCEL_URL`. They do not replace `BETTER_AUTH_URL`.

Add a Vercel cron for `GET /api/cron/outbox` (also declared in `vercel.json` as `0 8 * * *`, once daily at 08:00 UTC, compatible with Hobby). Vercel sends `Authorization: Bearer $CRON_SECRET`. The handler drains `outbox_jobs` and sends booking confirmation mail over SMTP when `SMTP_*` is set. Without SMTP the job fails and retries. On Hobby the run may land anywhere in that UTC hour.

`vercel.json` also declares `GET /api/cron/tagesmappe` every hour (`0 * * * *`). The handler writes tomorrow’s Tagesmappe only when the Europe/Berlin hour is 15:00. Staff can freeze the same sheet with `POST /api/tagesmappe`. Hobby allows only daily crons, so that hourly job needs a plan that can run it. Apply `0027_guest_edit_and_folder.sql` before the freeze can store a sheet.

## Confirmed venue rule

Recorded decisions live in `docs/business-decisions.md`. After migration and one active location, publish them onto Neon (direct migrate URL, never on the Vercel runtime):

```sh
VENUE_RULE_CONFIRM=1 pnpm db:publish-venue-rule
```

That writes a published `venue_rules` row with buffers 0, adult seating `required`, the cancellation policy, `fixture = false`, and `business_decisions_confirmed = true`. IT → Stammdaten does not flip that flag.

## What stays off until you decide

- Campaign pause windows, weather campaigns, loyalty rates, and working-time law copy remain unapproved where marked in `docs/business-decisions.md`.
- SMS, push, card processor, and Ready2Order stay off. Booked value is not cash received.
- A weather provider. The signed-in workplace does not show the sample forecast.
- A second factor, until you set `MASULINO_REQUIRE_MFA=1`. There is no phishing-resistant key and no helpdesk reset.

## Sign-in

Staff open the workplace with email and password. Inhaber, IT, Leiter, and Mitarbeiter follow that path. Better Auth stays mounted. The TOTP plugin, the enroll screen, and the code screen run only when `MASULINO_REQUIRE_MFA=1`. While the flag is off, an existing authenticator does not ask for a code or a backup code.

Synthetic `@example.test` accounts have their authenticator rows removed on the next sign-in, through the auth database role. That clears the current IT and owner logins without a backup-code step. Other people’s authenticator secrets stay stored, and they are used again only after the flag is turned on.

When the flag is on, backup codes are shown once at enrollment and stored hashed. The first request after enrollment revokes other sessions that were created before the second factor existed.

A tenant needs at least one active `locations` row. `pnpm bootstrap:owner` creates `hauptstandort`. If an older bootstrap omitted it, run `DATABASE_URL_MIGRATE='…' pnpm db:ensure-location` once.

The next person is created in the signed-in app, not from a laptop. The bootstrapped Inhaber opens IT → Benutzer, enters name, email, role, location when the role needs one, and a password. The account is written to the database this deployment already uses. The password is shown once and stored as a hash. IT can then create IT, Leiter, and Mitarbeiter. IT cannot create or remove an Inhaber. The last active Inhaber cannot be removed. Leiter and Mitarbeiter open only Buchungen and the Tagesmappe at their location.

Personal holds the roster without a login. Inhaber and IT can invite a roster person by email from the employee sheet. The mail uses the same SMTP settings as the password reset. The invited person opens `/?einladung=…`, sets a name and password, and the login is linked to that roster row. Apply `0021_personal_roster.sql` before that screen can save. Leiter no longer invites staff; only Inhaber and IT do.

Post can write, reply, and store a signature plus compose templates after `0022_mailbox_compose.sql`. Automatic mail rules may cover intake, reschedule, and applications after `0023_mail_rules_open.sql`. Those three new system rules start switched off.

A guest opens `/?buchung=…` from the confirmation or reminder mail and can change a confirmed booking until 15:00 the day before. That page needs no staff login and no website key. Apply `0027_guest_edit_and_folder.sql` before the link can be issued.

`pnpm staff:add` remains only for the case where nobody can sign in. It needs the gitignored migration URL and is not the way to add each person:

```sh
STAFF_ADD_CONFIRM=1 STAFF_EMAIL='user@example.test' STAFF_PASSWORD='password' STAFF_CLEAR_MFA=1 pnpm staff:add
```

Default role is `tenant_owner`. Do not put Neon URLs or passwords in tracked files. Local `pnpm dev:workspace` seeds synthetic logins into the embedded database only. It does not copy those rows to Neon.

## Public demo on the Vercel database

`pnpm db:seed` stays local. It throws when `NODE_ENV=production` or when `DATABASE_URL_MIGRATE` is not `127.0.0.1` or `localhost`. `pnpm build`, the Vercel build, and `pnpm dev:workspace` do not call the demo command.

The signed-in workplace at `https://masulino-rho.vercel.app` reads Postgres. It does not show the browser fixtures, and opening Buchungen or Übersicht does not invent guests. That database is the bootstrapped tenant `masulino` at location `hauptstandort`, not the local Spielwelt seed. A till report stays empty when the `pos` tables are not there yet.

`pnpm db:demo-seed` is still only the local-shaped Spielwelt database. It stores staff logins and the floor, and it does not insert sample parties. Those staff logins are a public demo on the Vercel database:

| Email | Password |
| --- | --- |
| `user@example.test` | `password` |
| `owner.masulino@example.test`, `it.masulino@example.test`, `manager.masulino@example.test`, `reception.masulino@example.test`, `employee.masulino@example.test`, `revoked.masulino@example.test` | `Synthetic-Staff-1` |

`revoked.masulino@example.test` is the revoked login. Kasse stays empty. This repository has no till CSV, and the command does not invent POS lines.

Do not run the command against a database that already has real guests or an owner. It does not truncate. If a tenant with slug `masulino-spielwelt` already exists, it leaves that tenant in place and writes no parties. If any `tenant_owner` grant exists for a different tenant and Spielwelt is not there yet, it exits without writing.

One operator command. It reads the direct Neon URL from gitignored `.env.production.local` (`DATABASE_URL_MIGRATE`, pooling off, host without `-pooler`). Do not commit that file, and do not put `DATABASE_URL_MIGRATE` on the Vercel runtime.

```sh
MASULINO_DEMO_SEED_CONFIRM=synthetic pnpm db:demo-seed
```

## Website intake on this deploy

Apply migration `0014_website_public_intake.sql` and the later intake files through `0032_mail_sends_worker_read.sql` with the direct Neon URL before the first public request. Set `MASULINO_SITE_KEY` on the Vercel runtime. The live paths are German: `GET /api/public/oeffnungszeiten`, `GET /api/public/geburtstage/zeiten`, `GET /api/public/tische`, `GET /api/public/tische/monat`, `POST /api/public/geburtstage`, `POST /api/public/kitas`, `POST /api/public/bewerbungen`. Guest edit uses `GET /api/public/buchung`, `GET /api/public/buchung/zeiten`, and `POST /api/public/buchung` without the website key. The contract is `docs/website-api.md`. Intake needs exactly one active location. Capacity filtering for birthday windows needs Comfort/Deluxe and the floor tables. Weekend, holiday, Christmas Eve, and New Year birthday windows are `10:00–14:00 Uhr` and `15:00–19:00 Uhr` after `0024_weekend_birthday_slots.sql`. Toddlers count toward seating after `0025_toddler_count.sql`.

Without the auto-accept switch, a successful POST stores a request (`angefragt` / `eingegangen`) and staff acceptance creates the reservation. With the switch on, a free window is accepted at once. The rules sit next to the switch on the bookings page. Stored open requests stay until staff accept them, unless the saved rule also checks open requests.

## What this hosting still is not

The shell is still the Vinext prototype. Domain packages stay the source of the business rules. Booking mail sends when `SMTP_*` is set. Inhaber and IT open Post for that same mailbox: folders, reading, filing, writing, and replies. Bilder stores uploads, and Werbeversand sends nothing, and the demo campaigns under Kunden stay previews. SMS, cards, Ready2Order, and weather stay off. The older English birthday paths `/api/public/birthdays` are not mounted. The build machine region in the Vercel log is separate from the function region: `fra1` is where the function runs, not necessarily where the build logs say the compiler ran.
