import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { closePools, rows, withTenant } from "@masulino/database";
import { websiteBirthdaySchema } from "@masulino/contracts";
import { defaultPreparationTasks, planSeating, seatFill } from "@masulino/indoor-play";
import {
  acceptOpenWebsiteRequests,
  previewOpenWebsiteRequests,
  saveIntakeSettings,
} from "@masulino/reservations";
import { lockFixture, reset, seed, staff, unlockFixture } from "./test/fixture";

function birthday(nachname: string, kinder: number) {
  return websiteBirthdaySchema.parse({
    buchung: "geburtstag",
    datum: "2026-12-21",
    zeitfenster: "14:30\u201319:00 Uhr",
    paket: "comfort",
    kind_name: "Lea",
    kind_alter: "8",
    kinder,
    erwachsene: 2,
    erwachsenenZusatz: false,
    summeVorschau: 0,
    vorname: "Ada",
    nachname,
    anrede: "Frau",
    adresse: "Spielstrasse 1",
    plz: "65183",
    email: `${nachname.toLowerCase()}@example.test`,
    telefon: "0611123456",
    datenschutz: "on",
    website: "",
  });
}

describe.sequential("intake preview", () => {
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

  it("plans stored requests without writing, then accepts the same tables", async () => {
    const fixture = await seed();
    await withTenant(fixture.tenantA, async (tx) => {
      await tx.execute(sql`
        insert into packages (
          id, tenant_id, location_id, name, duration_minutes, price_minor, currency,
          min_children, max_children, public_code, fixture
        ) values (
          ${randomUUID()}, ${fixture.tenantA}, ${fixture.locationA}, 'Comfort', 270, 0, 'EUR',
          3, 60, 'comfort', false
        )
      `);
      for (const booking of [birthday("Berg", 8), birthday("Klein", 8)]) {
        await tx.execute(sql`
          insert into website_booking_requests (tenant_id, location_id, kind, status, payload)
          values (
            ${fixture.tenantA}, ${fixture.locationA}, 'geburtstag', 'angefragt',
            ${JSON.stringify(booking)}::jsonb
          )
        `);
      }
    });

    await saveIntakeSettings({
      actor: staff(fixture),
      locationId: fixture.locationA,
      autoAccept: true,
      correlationId: randomUUID(),
    });

    const preview = await previewOpenWebsiteRequests({
      actor: staff(fixture),
      locationId: fixture.locationA,
      planFloor: planSeating,
      includeStored: true,
    });
    expect(preview).toHaveLength(2);
    expect(preview.every((row) => row.outcome === "buchung")).toBe(true);
    expect(preview[0]?.tables.length).toBeGreaterThan(0);
    expect(preview[1]?.tables.length).toBeGreaterThan(0);
    expect(preview[0]?.tables).not.toEqual(preview[1]?.tables);
    expect(seatFill(preview[0]!.tables, preview[0]!.people).ratio).toBeGreaterThan(0);

    const before = await withTenant(fixture.tenantA, async (tx) =>
      rows<{ id: string }>(tx, sql`select id from reservations`),
    );
    expect(before).toHaveLength(0);

    const accepted = await acceptOpenWebsiteRequests({
      actor: staff(fixture),
      locationId: fixture.locationA,
      planFloor: planSeating,
      preparationTasks: defaultPreparationTasks(),
      includeStored: true,
    });
    expect(accepted.accepted).toBe(2);

    const seated = await withTenant(fixture.tenantA, async (tx) =>
      rows<{ request_id: string; name: string }>(
        tx,
        sql`
          select r.id::text as request_id, res.name
          from website_booking_requests r
          join allocations a on a.reservation_id = r.reservation_id
          join resources res on res.id = a.resource_id
          order by r.received_at, res.name
        `,
      ),
    );
    for (const row of preview) {
      const names = seated.filter((item) => item.request_id === row.id).map((item) => item.name);
      expect(names).toEqual(row.tables.map((table) => `Tisch ${table}`));
    }
  });
});
