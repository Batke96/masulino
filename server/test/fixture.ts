import { randomUUID } from "node:crypto";
import { publishedVenueRuleDefaults } from "@masulino/contracts";
import { floorModules } from "@masulino/indoor-play";
import pg from "pg";
import type { ActorContext } from "@masulino/core";

export const hours = publishedVenueRuleDefaults.openingHours;

export type Fixture = {
  tenantA: string;
  tenantB: string;
  locationA: string;
  principalA: string;
  packageId: string;
};

export async function admin() {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL_MIGRATE });
  await client.connect();
  return client;
}

const LOCK_KEY = 874521;
const lockState = ((globalThis as { __masulinoFixtureLock?: { clients: pg.Client[] } }).__masulinoFixtureLock ??= {
  clients: [],
});

/** Serializes fixture reset across Vitest workers that share one Postgres. */
export async function lockFixture(): Promise<void> {
  const client = await admin();
  await client.query("select pg_advisory_lock($1)", [LOCK_KEY]);
  lockState.clients.push(client);
}

export async function unlockFixture(): Promise<void> {
  const client = lockState.clients.pop();
  if (!client) return;
  try {
    await client.query("select pg_advisory_unlock($1)", [LOCK_KEY]);
  } finally {
    await client.end();
  }
}

export async function reset(): Promise<void> {
  const client = await admin();
  await client.query(`
    truncate table
      workforce_roster_corrections, workforce_roster_punches, workforce_roster_shifts, workforce_roster_plans,
      workforce_roster_rules, workforce_employee_exceptions, workforce_employee_availability, workforce_employees,
      time_effective_entries, time_correction_requests, time_punches, schedule_shifts, schedule_plans,
      leave_entries, availability_windows, availability_revisions, workforce_settings,
      allocations, reservation_tasks, reservations, reservation_intake_settings, idempotency_keys,
      notification_previews, rate_buckets, mail_sends, outbox_jobs, mail_rules, mailbox_assets, mailbox_templates, mailbox_signature, combination_resources, combinations,
      packages, venue_rules, closures, resources, staff_invitations, grants, memberships,
      module_entitlements, locations, audit_events, security_events, principals, tenants
    restart identity cascade
  `);
  await client.end();
}

export async function seed(): Promise<Fixture> {
  const client = await admin();
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const locationA = randomUUID();
  const principalA = randomUUID();
  const packageId = randomUUID();
  const combo = randomUUID();
  const ruleId = randomUUID();
  await client.query(`insert into tenants (id, slug, name) values ($1, 'a', 'A'), ($2, 'b', 'B')`, [
    tenantA,
    tenantB,
  ]);
  await client.query(
    `insert into locations (id, tenant_id, slug, name, timezone) values ($1, $2, 'wiesbaden', 'Wiesbaden', 'Europe/Berlin')`,
    [locationA, tenantA],
  );
  await client.query(
    `insert into principals (id, issuer, subject, email, display_name) values ($1, 'urn:masulino:better-auth', 'subject-a', 'a@example.test', 'A')`,
    [principalA],
  );
  for (const module of floorModules()) {
    await client.query(
      `insert into resources (id, tenant_id, location_id, name, capacity_children) values ($1, $2, $3, $4, $5)`,
      [randomUUID(), tenantA, locationA, module.name, module.seats],
    );
  }
  await client.query(
    `insert into combinations (id, tenant_id, location_id, name, min_children, max_children, max_adults)
     values ($1, $2, $3, 'Nur Tisch 1', 1, 8, 20)`,
    [combo, tenantA, locationA],
  );
  await client.query(
    `insert into packages (id, tenant_id, location_id, name, duration_minutes, price_minor, currency, min_children, max_children, fixture)
     values ($1, $2, $3, 'Fixture', 120, 10000, 'EUR', 1, 8, true)`,
    [packageId, tenantA, locationA],
  );
  await client.query(
    `insert into venue_rules (
      id, tenant_id, location_id, version, status, timezone, buffer_before_minutes, buffer_after_minutes,
      slot_minutes, horizon_days, opening_hours, adult_seating, cancellation_policy,
      business_decisions_confirmed, fixture, published_at
    ) values (
      $1, $2, $3, 1, 'published', $5, $6, $7, $8, $9, $4::jsonb, $10, $11, true, false, now()
    )`,
    [
      ruleId,
      tenantA,
      locationA,
      JSON.stringify(hours),
      publishedVenueRuleDefaults.timezone,
      publishedVenueRuleDefaults.bufferBeforeMinutes,
      publishedVenueRuleDefaults.bufferAfterMinutes,
      publishedVenueRuleDefaults.slotMinutes,
      publishedVenueRuleDefaults.horizonDays,
      publishedVenueRuleDefaults.adultSeating,
      publishedVenueRuleDefaults.cancellationPolicy,
    ],
  );
  await client.query(
    `insert into module_entitlements (tenant_id, module_id, enabled) values
      ($1, 'core', true), ($1, 'reservations', true), ($1, 'content', true)`,
    [tenantA],
  );
  await client.end();
  return { tenantA, tenantB, locationA, principalA, packageId };
}

export function staff(fixture: Fixture): ActorContext {
  return {
    principalId: fixture.principalA,
    tenantId: fixture.tenantA,
    membershipStatus: "active",
    grants: [{ roleKey: "employee", locationId: fixture.locationA }],
    entitlements: { core: true, reservations: true, content: true },
    mfaSatisfied: true,
  };
}

export function manager(fixture: Fixture): ActorContext {
  return {
    ...staff(fixture),
    grants: [{ roleKey: "lead", locationId: fixture.locationA }],
    mfaSatisfied: true,
  };
}
