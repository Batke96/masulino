import { randomUUID } from "node:crypto";
import pg from "pg";
import { publishedVenueRuleDefaults } from "@masulino/contracts";
import { loadProductionOperatorEnv, loadRootEnv } from "./load-env";

/**
 * Publish the confirmed venue rule from docs/business-decisions.md onto the
 * first active location. Uses DATABASE_URL_MIGRATE only.
 *
 *   VENUE_RULE_CONFIRM=1 pnpm db:publish-venue-rule
 *
 * With .env.production.local loaded for Neon. Does not truncate reservations.
 */
loadRootEnv();
if (process.env.VENUE_RULE_CONFIRM === "1") {
  loadProductionOperatorEnv();
}

if (process.env.VENUE_RULE_CONFIRM !== "1") {
  throw new Error("Set VENUE_RULE_CONFIRM=1 to publish the confirmed venue rule.");
}

const migrateUrl = process.env.DATABASE_URL_MIGRATE;
if (!migrateUrl) throw new Error("Missing DATABASE_URL_MIGRATE");

const client = new pg.Client({ connectionString: migrateUrl });
await client.connect();

const location = await client.query<{
  id: string;
  tenant_id: string;
  name: string;
  timezone: string;
}>(
  `select l.id, l.tenant_id, l.name, l.timezone
   from locations l
   join tenants t on t.id = l.tenant_id
   where l.status = 'active' and t.status = 'active'
   order by l.created_at
   limit 1`,
);
if (!location.rowCount) {
  throw new Error("No active location. Bootstrap an owner/location first.");
}
const row = location.rows[0]!;
const defaults = publishedVenueRuleDefaults;

await client.query("begin");
try {
  const current = await client.query<{ version: number }>(
    `select version from venue_rules
     where location_id = $1 and status = 'published'
     order by version desc limit 1`,
    [row.id],
  );
  const nextVersion = (current.rows[0]?.version ?? 0) + 1;
  await client.query(
    `update venue_rules set status = 'draft' where location_id = $1 and status = 'published'`,
    [row.id],
  );
  await client.query(
    `insert into venue_rules (
      id, tenant_id, location_id, version, status, timezone, buffer_before_minutes, buffer_after_minutes,
      slot_minutes, horizon_days, opening_hours, adult_seating, cancellation_policy,
      business_decisions_confirmed, fixture, published_at
    ) values (
      $1, $2, $3, $4, 'published', $5, $6, $7, $8, $9, $10::jsonb, $11, $12, true, false, now()
    )`,
    [
      randomUUID(),
      row.tenant_id,
      row.id,
      nextVersion,
      row.timezone || defaults.timezone,
      defaults.bufferBeforeMinutes,
      defaults.bufferAfterMinutes,
      defaults.slotMinutes,
      defaults.horizonDays,
      JSON.stringify(defaults.openingHours),
      defaults.adultSeating,
      defaults.cancellationPolicy,
    ],
  );
  await client.query("commit");
  console.log(
    `Published venue rule v${nextVersion} for ${row.name} (buffers 0, adult seating required, business decisions confirmed).`,
  );
} catch (error) {
  await client.query("rollback");
  throw error;
} finally {
  await client.end();
}
