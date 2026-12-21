import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { closePools, rows, withTenant } from "@masulino/database";
import { websiteBirthdaySchema } from "@masulino/contracts";
import { defaultPreparationTasks, planSeating } from "@masulino/indoor-play";
import { acceptWebsiteRequest, createStaffBooking, dailyView, storePublicBirthday } from "@masulino/reservations";
import { admin, lockFixture, reset, seed, staff, unlockFixture } from "./test/fixture";

describe.sequential("tenant isolation and allocation", () => {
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

  it("hides tenant rows without context and across tenants", async () => {
    const fixture = await seed();
    await withTenant(fixture.tenantA, async (tx) => {
      await tx.execute(sql`
        insert into closures (tenant_id, location_id, starts_on, ends_on, reason)
        values (${fixture.tenantA}, ${fixture.locationA}, '2026-12-24', '2026-12-24', 'synthetic')
      `);
    });
    const { getAppDb } = await import("@masulino/database");
    const leaked = await getAppDb().transaction(async (tx) => rows<{ id: string }>(tx, sql`select id from closures`));
    expect(leaked).toEqual([]);
    const other = await withTenant(fixture.tenantB, async (tx) => rows(tx, sql`select id from closures`));
    expect(other).toEqual([]);
    const own = await withTenant(fixture.tenantA, async (tx) => rows(tx, sql`select id from closures`));
    expect(own).toHaveLength(1);
  });

  it("does not let the worker or auth role read reservations", async () => {
    const { getPool } = await import("@masulino/database");
    const worker = await getPool("worker").connect();
    await expect(worker.query("select * from reservations")).rejects.toThrow();
    worker.release();
    const auth = await getPool("auth").connect();
    await expect(auth.query("select * from reservations")).rejects.toThrow();
    auth.release();
  });

  it("seats two parties of eight on different modules after the freeze", async () => {
    const fixture = await seed();
    const input = {
      locationId: fixture.locationA,
      localDate: "2026-06-15",
      localTime: "14:00",
      childrenCount: 8,
      adultCount: 2,
      packageId: fixture.packageId,
      organizerName: "Familie Test",
      organizerEmail: "guest@example.test",
      organizerPhone: "030123",
      sourceChannel: "staff_phone" as const,
      notes: "",
      mode: "confirm" as const,
    };
    const first = await createStaffBooking({
      actor: staff(fixture),
      input: { ...input, idempotencyKey: "slot-a-key" },
      correlationId: randomUUID(),
      planFloor: planSeating,
      preparationTasks: defaultPreparationTasks,
    });
    const second = await createStaffBooking({
      actor: staff(fixture),
      input: { ...input, idempotencyKey: "slot-b-key", organizerEmail: "other@example.test" },
      correlationId: randomUUID(),
      planFloor: planSeating,
      preparationTasks: defaultPreparationTasks,
    });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    const allocations = await withTenant(fixture.tenantA, async (tx) =>
      rows<{ resource_id: string }>(tx, sql`select resource_id from allocations order by resource_id`),
    );
    expect(allocations).toHaveLength(2);
    expect(allocations[0]?.resource_id).not.toBe(allocations[1]?.resource_id);
    const day = await dailyView({
      actor: staff(fixture),
      locationId: fixture.locationA,
      localDate: "2026-06-15",
    });
    expect(day.filter((row) => row.status === "confirmed")).toHaveLength(2);
    expect(day[0]?.tasks.some((task) => task.status === "open")).toBe(true);
  });

  it("replays an identical booking and rejects a reused key with a different payload", async () => {
    const fixture = await seed();
    const base = {
      actor: staff(fixture),
      correlationId: randomUUID(),
      planFloor: planSeating,
      preparationTasks: defaultPreparationTasks,
      input: {
        locationId: fixture.locationA,
        idempotencyKey: "same-key-0001",
        localDate: "2026-06-16",
        localTime: "11:00",
        childrenCount: 4,
        adultCount: 2,
        packageId: fixture.packageId,
        organizerName: "Familie Test",
        organizerEmail: "guest@example.test",
        organizerPhone: "030123",
        sourceChannel: "staff_phone" as const,
        notes: "",
        mode: "confirm" as const,
      },
    };
    const created = await createStaffBooking(base);
    const replay = await createStaffBooking(base);
    expect(created.ok && replay.ok && created.booking.id === replay.booking.id).toBe(true);
    await expect(
      createStaffBooking({
        ...base,
        input: { ...base.input, childrenCount: 5 },
      }),
    ).rejects.toMatchObject({ code: "idempotency_mismatch" });
  });

  it("keeps one reservation when two staff accept the same birthday", async () => {
    const fixture = await seed();
    const client = await admin();
    await client.query(`update packages set public_code = 'comfort' where id = $1`, [fixture.packageId]);
    const requestId = randomUUID();
    const booking = websiteBirthdaySchema.parse({
      buchung: "geburtstag",
      datum: "2026-12-14",
      zeitfenster: "10:00\u201314:00 Uhr",
      paket: "comfort",
      kind_name: "Lea",
      kind_alter: "8",
      kinder: 4,
      erwachsene: 2,
      erwachsenenZusatz: false,
      summeVorschau: 0,
      vorname: "Ada",
      nachname: "Test",
      anrede: "Frau",
      adresse: "Spielstrasse 1",
      plz: "65183",
      email: "gast@example.test",
      telefon: "0611123456",
      datenschutz: "on",
      website: "",
    });
    await client.query(
      `insert into website_booking_requests (id, tenant_id, location_id, kind, status, payload)
       values ($1, $2, $3, 'geburtstag', 'angefragt', $4::jsonb)`,
      [requestId, fixture.tenantA, fixture.locationA, JSON.stringify(booking)],
    );
    await client.end();
    const other = { ...staff(fixture), principalId: randomUUID() };
    const shared = {
      locationId: fixture.locationA,
      requestId,
      planFloor: planSeating,
      preparationTasks: defaultPreparationTasks(),
    };
    const [left, right] = await Promise.all([
      acceptWebsiteRequest({ ...shared, actor: staff(fixture), correlationId: randomUUID() }),
      acceptWebsiteRequest({ ...shared, actor: other, correlationId: randomUUID() }),
    ]);
    expect(left.ok).toBe(true);
    expect(right.ok).toBe(true);
    if (left.ok && right.ok) expect(left.reference).toBe(right.reference);
    const stored = await withTenant(fixture.tenantA, async (tx) =>
      rows<{ id: string }>(tx, sql`select id from reservations`),
    );
    expect(stored).toHaveLength(1);
  });

  it("stores one row when the same birthday form arrives twice at once", async () => {
    const fixture = await seed();
    const booking = websiteBirthdaySchema.parse({
      buchung: "geburtstag",
      datum: "2026-12-21",
      zeitfenster: "10:00\u201314:00 Uhr",
      paket: "comfort",
      kind_name: "Lea",
      kind_alter: "8",
      kinder: 4,
      erwachsene: 1,
      erwachsenenZusatz: false,
      summeVorschau: 0,
      vorname: "Ada",
      nachname: "Test",
      anrede: "Frau",
      adresse: "Spielstrasse 1",
      plz: "65183",
      email: "gast@example.test",
      telefon: "0611123456",
      datenschutz: "on",
      website: "",
    });
    const [left, right] = await Promise.all([
      storePublicBirthday({ booking, idempotencyKey: null, planFloor: planSeating }),
      storePublicBirthday({ booking, idempotencyKey: null, planFloor: planSeating }),
    ]);
    expect(left.ok && right.ok).toBe(true);
    if (left.ok && right.ok) {
      const replayed = [left.replayed, right.replayed].filter(Boolean);
      expect(replayed).toHaveLength(1);
    }
    const stored = await withTenant(fixture.tenantA, async (tx) =>
      rows<{ id: string }>(tx, sql`select id from website_booking_requests`),
    );
    expect(stored).toHaveLength(1);
  });
});
