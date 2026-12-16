import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import {
  createStaffAccount,
  issuePasswordReset,
  listAccountDirectory,
  removeStaffAccount,
  resetStaffPassword,
  type ActorContext,
} from "@masulino/core";
import { closePools, getPool, rows, withTenant } from "@masulino/database";
import { getAuth } from "./src/auth";
import { handleApiRequest } from "./src/api-entry";
import { handleForgotPassword } from "./src/handlers/passwords";
import { staffCredentials } from "./src/staff-credentials";
import { admin, lockFixture, reset, seed, unlockFixture, type Fixture } from "./test/fixture";

type Actors = {
  fixture: Fixture;
  itActor: ActorContext;
  ownerActor: ActorContext;
  adminActor: ActorContext;
  ownerMembershipId: string;
};

function actor(fixture: Fixture, principalId: string, roleKey: ActorContext["grants"][number]["roleKey"]): ActorContext {
  return {
    principalId,
    tenantId: fixture.tenantA,
    membershipStatus: "active",
    grants: [{ roleKey, locationId: roleKey === "lead" || roleKey === "employee" ? fixture.locationA : null }],
    entitlements: { core: true, reservations: true, content: true },
    mfaSatisfied: true,
  };
}

async function directoryFixture(): Promise<Actors> {
  const fixture = await seed();
  const client = await admin();
  const itPrincipal = randomUUID();
  const ownerPrincipal = randomUUID();
  const adminPrincipal = randomUUID();
  const itMembership = randomUUID();
  const ownerMembership = randomUUID();
  const adminMembership = randomUUID();
  await client.query(
    `insert into principals (id, issuer, subject, email, display_name) values
      ($1, 'urn:masulino:better-auth', $2, 'it-actor@example.test', 'IT'),
      ($3, 'urn:masulino:better-auth', $4, 'owner-actor@example.test', 'Inhaber'),
      ($5, 'urn:masulino:better-auth', $6, 'admin-actor@example.test', 'Leiter')`,
    [itPrincipal, `subject-${itPrincipal}`, ownerPrincipal, `subject-${ownerPrincipal}`, adminPrincipal, `subject-${adminPrincipal}`],
  );
  await client.query(
    `insert into memberships (id, tenant_id, principal_id, status) values
      ($1, $2, $3, 'active'),
      ($4, $2, $5, 'active'),
      ($6, $2, $7, 'active')`,
    [itMembership, fixture.tenantA, itPrincipal, ownerMembership, ownerPrincipal, adminMembership, adminPrincipal],
  );
  await client.query(
    `insert into grants (tenant_id, membership_id, role_key, location_id) values
      ($1, $2, 'it', null),
      ($1, $3, 'tenant_owner', null),
      ($1, $4, 'lead', $5)`,
    [fixture.tenantA, itMembership, ownerMembership, adminMembership, fixture.locationA],
  );
  const rule = await client.query<{ id: string }>(`select id from venue_rules where tenant_id = $1 limit 1`, [
    fixture.tenantA,
  ]);
  await client.query(
    `insert into reservations (
      id, tenant_id, location_id, reference, status, organizer_name, organizer_email, organizer_phone,
      starts_at, ends_at, local_date, children_count, adult_count, package_id, package_name_snapshot,
      price_minor_snapshot, currency_snapshot, rule_id, rule_version_snapshot, source_channel
    ) values (
      $1, $2, $3, 'MS-KEEP-1', 'confirmed', 'Familie Bleibt', 'bleibt@example.test', '030123',
      (current_date::timestamp + time '14:00') at time zone 'Europe/Berlin',
      (current_date::timestamp + time '16:00') at time zone 'Europe/Berlin',
      (timezone('Europe/Berlin', now()))::date,
      4, 2, $4, 'Fixture', 10000, 'EUR', $5, 1, 'staff_phone'
    )`,
    [randomUUID(), fixture.tenantA, fixture.locationA, fixture.packageId, rule.rows[0]?.id],
  );
  await client.query(
    `insert into closures (tenant_id, location_id, starts_on, ends_on, reason)
     values ($1, $2, '2026-12-24', '2026-12-24', 'synthetic')`,
    [fixture.tenantA, fixture.locationA],
  );
  await client.end();
  return {
    fixture,
    itActor: actor(fixture, itPrincipal, "it"),
    ownerActor: actor(fixture, ownerPrincipal, "tenant_owner"),
    adminActor: actor(fixture, adminPrincipal, "lead"),
    ownerMembershipId: ownerMembership,
  };
}

async function signIn(email: string, secret: string): Promise<Response> {
  return getAuth().handler(
    new Request("http://localhost:5173/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:5173",
      },
      body: JSON.stringify({ email, password: secret }),
    }),
  );
}

async function counts(tenantId: string) {
  return withTenant(tenantId, async (tx) =>
    rows<{ reservations: number; closures: number; packages: number; audits: number }>(
      tx,
      sql`
        select
          (select count(*)::int from reservations) as reservations,
          (select count(*)::int from closures) as closures,
          (select count(*)::int from packages) as packages,
          (select count(*)::int from audit_events) as audits
      `,
    ),
  );
}

describe.sequential("staff account create and remove", () => {
  beforeEach(async () => {
    await lockFixture();
    await reset();
  });

  afterEach(async () => {
    await unlockFixture();
  });

  afterAll(async () => {
    await closePools();
  });

  it("creates a Mitarbeiter login inside the tenant and removes it without erasing bookings", async () => {
    const { fixture, itActor, adminActor } = await directoryFixture();
    const appRole = await withTenant(fixture.tenantA, async (tx) =>
      rows<{ role_name: string }>(tx, sql`select current_user as role_name`),
    );
    expect(appRole[0]?.role_name).toBe("masulino_app");
    const auth = await getPool("auth").connect();
    const authRole = await auth.query<{ role_name: string }>("select current_user as role_name");
    expect(authRole.rows[0]?.role_name).toBe("masulino_auth");
    auth.release();

    const email = `empfang-${randomUUID()}@example.test`;
    await expect(
      createStaffAccount(
        itActor,
        { name: "Inhaber Versuch", email: `owner-${randomUUID()}@example.test`, roleKey: "tenant_owner", locationId: null },
        randomUUID(),
        staffCredentials,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      createStaffAccount(
        itActor,
        {
          name: "IT Standort",
          email: `it-ort-${randomUUID()}@example.test`,
          roleKey: "it",
          locationId: fixture.locationA,
        },
        randomUUID(),
        staffCredentials,
      ),
    ).rejects.toMatchObject({ code: "validation", message: "location_not_allowed" });
    await expect(
      createStaffAccount(
        itActor,
        { name: "Ohne Standort", email: `ohne-${randomUUID()}@example.test`, roleKey: "employee", locationId: null },
        randomUUID(),
        staffCredentials,
      ),
    ).rejects.toMatchObject({ code: "validation", message: "location_required" });
    await expect(
      createStaffAccount(
        adminActor,
        {
          name: "Leitung",
          email: `leitung-${randomUUID()}@example.test`,
          roleKey: "it",
          locationId: null,
        },
        randomUUID(),
        staffCredentials,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    const before = await counts(fixture.tenantA);
    const created = await createStaffAccount(
      itActor,
      { name: "Nora Mitarbeiter", email, roleKey: "employee", locationId: fixture.locationA },
      randomUUID(),
      staffCredentials,
    );
    expect(created.email).toBe(email);
    expect(created.password.length).toBeGreaterThanOrEqual(16);
    const flagged = await withTenant(fixture.tenantA, async (tx) =>
      rows<{ password_must_change: boolean }>(
        tx,
        sql`
          select p.password_must_change
          from principals p
          join memberships m on m.principal_id = p.id
          where m.id = ${created.membershipId}
        `,
      ),
    );
    expect(flagged[0]?.password_must_change).toBe(true);

    const { getAppDb } = await import("@masulino/database");
    const hidden = await getAppDb().transaction(async (tx) => rows<{ id: string }>(tx, sql`select id from memberships`));
    expect(hidden).toEqual([]);

    const visible = await withTenant(fixture.tenantA, async (tx) =>
      rows<{ subject: string; status: string }>(
        tx,
        sql`
          select p.subject, m.status
          from memberships m
          join principals p on p.id = m.principal_id
          where m.id = ${created.membershipId}
        `,
      ),
    );
    expect(visible[0]?.status).toBe("active");
    const subject = visible[0]?.subject ?? "";
    const stored = await getPool("auth").connect();
    const account = await stored.query<{ password: string | null }>(
      `select password from identity.account where user_id = $1 and provider_id = 'credential'`,
      [subject],
    );
    stored.release();
    const hash = account.rows[0]?.password ?? "";
    expect(hash).not.toBe("");
    expect(hash).not.toContain(created.password);
    const context = await getAuth().$context;
    expect(await context.password.verify({ hash, password: created.password })).toBe(true);

    const audit = await withTenant(fixture.tenantA, async (tx) =>
      rows<{ action: string; changes: string }>(
        tx,
        sql`select action, changes::text as changes from audit_events order by created_at`,
      ),
    );
    expect(audit.some((row) => row.action === "core.users.create")).toBe(true);
    const createRow = audit.find((row) => row.action === "core.users.create");
    expect(createRow?.changes).toContain("[redacted]");
    expect(createRow?.changes).not.toContain(created.password);
    expect(createRow?.changes).not.toContain(email);

    const signedIn = await signIn(email, created.password);
    await signedIn.text();
    expect(signedIn.status).toBe(200);

    const directory = await listAccountDirectory(itActor);
    const person = directory.people.find((item) => item.email === email);
    expect(person?.roleKey).toBe("employee");
    expect(person?.removable).toBe(true);
    expect(directory.roles.map((role) => role.roleKey)).not.toContain("tenant_owner");
    expect(directory.people.find((item) => item.roleKey === "tenant_owner")?.removable).toBe(false);

    await removeStaffAccount(itActor, created.membershipId, randomUUID(), staffCredentials);
    const afterSignIn = await signIn(email, created.password);
    await afterSignIn.text();
    expect(afterSignIn.ok).toBe(false);

    const after = await counts(fixture.tenantA);
    expect(after[0]?.reservations).toBe(before[0]?.reservations);
    expect(after[0]?.closures).toBe(before[0]?.closures);
    expect(after[0]?.packages).toBe(before[0]?.packages);
    expect((after[0]?.audits ?? 0) > (before[0]?.audits ?? 0)).toBe(true);
    const remaining = await withTenant(fixture.tenantA, async (tx) =>
      rows<{ status: string; reference: string | null }>(
        tx,
        sql`
          select m.status, r.reference
          from memberships m
          left join reservations r on r.reference = 'MS-KEEP-1'
          where m.id = ${created.membershipId}
        `,
      ),
    );
    expect(remaining[0]?.status).toBe("revoked");
    expect(remaining.some((row) => row.reference === "MS-KEEP-1")).toBe(true);
    const gone = await getPool("auth").connect();
    const user = await gone.query(`select id from identity."user" where email = $1`, [email]);
    gone.release();
    expect(user.rowCount).toBe(0);
    const listed = await listAccountDirectory(itActor);
    expect(listed.people.some((item) => item.email === email)).toBe(false);
  });

  it("lets the owner create the first IT login and remove it again", async () => {
    const { ownerActor, adminActor } = await directoryFixture();
    const email = `ira-${randomUUID()}@example.test`;
    const ownerDirectory = await listAccountDirectory(ownerActor);
    expect(ownerDirectory.roles.map((role) => role.roleKey)).toEqual([
      "tenant_owner",
      "it",
      "lead",
      "employee",
    ]);
    await expect(
      createStaffAccount(
        ownerActor,
        { name: "Ira mit Standort", email: `ort-${randomUUID()}@example.test`, roleKey: "it", locationId: "00000000-0000-4000-8000-000000000099" },
        randomUUID(),
        staffCredentials,
      ),
    ).rejects.toMatchObject({ code: "validation", message: "location_not_allowed" });
    await expect(
      createStaffAccount(
        adminActor,
        { name: "Verwaltung IT", email: `admin-it-${randomUUID()}@example.test`, roleKey: "it", locationId: null },
        randomUUID(),
        staffCredentials,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });

    const created = await createStaffAccount(
      ownerActor,
      { name: "Ira IT", email, roleKey: "it", locationId: null },
      randomUUID(),
      staffCredentials,
    );
    const listed = await listAccountDirectory(ownerActor);
    const person = listed.people.find((item) => item.email === email);
    expect(person?.roleKey).toBe("it");
    expect(person?.removable).toBe(true);
    expect(person?.locationId).toBeNull();

    const signedIn = await signIn(email, created.password);
    const body = (await signedIn.json()) as { twoFactorRedirect?: boolean; user?: unknown };
    expect(signedIn.status).toBe(200);
    expect(body.twoFactorRedirect === true || Boolean(body.user)).toBe(true);

    await removeStaffAccount(ownerActor, created.membershipId, randomUUID(), staffCredentials);
    const afterSignIn = await signIn(email, created.password);
    await afterSignIn.text();
    expect(afterSignIn.ok).toBe(false);
    const gone = await listAccountDirectory(ownerActor);
    expect(gone.people.some((item) => item.email === email)).toBe(false);
  });

  it("rejects removing an owner and the last owner", async () => {
    const { itActor, ownerActor, ownerMembershipId, fixture } = await directoryFixture();
    await expect(removeStaffAccount(itActor, ownerMembershipId, randomUUID(), staffCredentials)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      removeStaffAccount(ownerActor, ownerMembershipId, randomUUID(), staffCredentials),
    ).rejects.toMatchObject({ code: "last_owner" });
    const still = await withTenant(fixture.tenantA, async (tx) =>
      rows<{ status: string }>(tx, sql`select status from memberships where id = ${ownerMembershipId}`),
    );
    expect(still[0]?.status).toBe("active");
  });

  it("lets a location lead manage only Leiter and Mitarbeiter at that site", async () => {
    const { fixture, adminActor, ownerMembershipId } = await directoryFixture();
    const email = `mia-${randomUUID()}@example.test`;
    const created = await createStaffAccount(
      adminActor,
      { name: "Mia Mitarbeiter", email, roleKey: "employee", locationId: fixture.locationA },
      randomUUID(),
      staffCredentials,
    );
    const directory = await listAccountDirectory(adminActor);
    expect(directory.people.some((person) => person.email === email)).toBe(true);
    expect(directory.people.some((person) => person.roleKey === "tenant_owner" || person.roleKey === "it")).toBe(false);
    expect(directory.roles.map((role) => role.roleKey)).toEqual(["lead", "employee"]);
    expect(directory.locations.map((location) => location.id)).toEqual([fixture.locationA]);
    await expect(
      createStaffAccount(
        adminActor,
        { name: "Fremd", email: `fremd-${randomUUID()}@example.test`, roleKey: "employee", locationId: randomUUID() },
        randomUUID(),
        staffCredentials,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      resetStaffPassword(adminActor, ownerMembershipId, randomUUID(), staffCredentials),
    ).rejects.toMatchObject({ code: "forbidden" });
    const reset = await resetStaffPassword(adminActor, created.membershipId, randomUUID(), staffCredentials);
    expect(reset.password).not.toBe(created.password);
    expect(reset.password.length).toBeGreaterThanOrEqual(16);
    const oldSignIn = await signIn(email, created.password);
    await oldSignIn.text();
    expect(oldSignIn.ok).toBe(false);
    const nextSignIn = await signIn(email, reset.password);
    await nextSignIn.text();
    expect(nextSignIn.status).toBe(200);
    const flagged = await withTenant(fixture.tenantA, async (tx) =>
      rows<{ password_must_change: boolean }>(
        tx,
        sql`select password_must_change from principals where id = ${created.principalId}`,
      ),
    );
    expect(flagged[0]?.password_must_change).toBe(true);
  });

  it("keeps the workplace closed until the temporary password is replaced", async () => {
    const { fixture, itActor } = await directoryFixture();
    const email = `wechsel-${randomUUID()}@example.test`;
    const created = await createStaffAccount(
      itActor,
      { name: "Wera Wechsel", email, roleKey: "employee", locationId: fixture.locationA },
      randomUUID(),
      staffCredentials,
    );
    const signedIn = await signIn(email, created.password);
    const cookie = signedIn.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    expect(cookie).not.toBe("");
    const session = await handleApiRequest(
      new Request("http://localhost:5173/api/session", { headers: { cookie, accept: "application/json" } }),
    );
    expect(await session.json()).toMatchObject({ access: "password_change" });
    const blocked = await handleApiRequest(
      new Request("http://localhost:5173/api/workspace", { headers: { cookie, accept: "application/json" } }),
    );
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toMatchObject({ details: "password_change_required" });
    const changed = await handleApiRequest(
      new Request("http://localhost:5173/api/account/password", {
        method: "POST",
        headers: { cookie, accept: "application/json", "content-type": "application/json", origin: "http://localhost:5173" },
        body: JSON.stringify({ currentPassword: created.password, newPassword: "Neues-Passwort-91" }),
      }),
    );
    expect(changed.status).toBe(200);
    const opened = await handleApiRequest(
      new Request("http://localhost:5173/api/session", { headers: { cookie, accept: "application/json" } }),
    );
    expect(await opened.json()).toMatchObject({ access: "active" });
    const subject = await withTenant(fixture.tenantA, async (tx) =>
      rows<{ subject: string }>(
        tx,
        sql`select subject from principals where id = ${created.principalId}`,
      ),
    );
    const token = await issuePasswordReset({
      principalId: created.principalId,
      subject: subject[0]?.subject ?? "",
    });
    expect(token).toBeTruthy();
    const reset = await handleApiRequest(
      new Request("http://localhost:5173/api/account/password/reset", {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json", origin: "http://localhost:5173" },
        body: JSON.stringify({ token, password: "Link-Passwort-91" }),
      }),
    );
    expect(reset.status).toBe(200);
    const withLink = await signIn(email, "Link-Passwort-91");
    await withLink.text();
    expect(withLink.status).toBe(200);
  });

  it("answers a forgotten password the same way for every address", async () => {
    const { fixture, itActor } = await directoryFixture();
    const email = `vergessen-${randomUUID()}@example.test`;
    await createStaffAccount(
      itActor,
      { name: "Vera Vergessen", email, roleKey: "employee", locationId: fixture.locationA },
      randomUUID(),
      staffCredentials,
    );
    const sent: string[] = [];
    const known = await handleForgotPassword(
      new Request("http://localhost:5173/api/account/password/forgot", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:5173" },
        body: JSON.stringify({ email }),
      }),
      async (_email, token) => {
        sent.push(token);
      },
    );
    const unknown = await handleForgotPassword(
      new Request("http://localhost:5173/api/account/password/forgot", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:5173" },
        body: JSON.stringify({ email: "fehlt@example.test" }),
      }),
      async () => {
        sent.push("unexpected");
      },
    );
    const knownBody = await known.json();
    const unknownBody = await unknown.json();
    expect(knownBody).toEqual(unknownBody);
    expect(knownBody).toEqual({
      ok: true,
      message: "Wenn ein Konto mit dieser Adresse besteht, geht ein Link hinaus. Er gilt 30 Minuten.",
    });
    expect(JSON.stringify(knownBody)).not.toContain("passwort=");
    expect(sent.some((token) => token === "unexpected")).toBe(false);
  });
});
