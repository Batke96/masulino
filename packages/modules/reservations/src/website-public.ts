import { createHash, randomUUID } from "node:crypto";
import {
  AppError,
  birthdaySlotLabels,
  isCalendarDate,
  publicOpening,
  windowMinutes,
  windowStart,
  type WebsiteApplication,
  type WebsiteBirthday,
  type WebsiteKita,
} from "@masulino/contracts";
import { pgCode, rows, withTenant, type Tx } from "@masulino/database";
import { sql } from "drizzle-orm";
import { bumpRate, loadBookingContext } from "./context";
import { prepareSeating, type PlanFloor } from "./floor-seat";
import { parseVenueLocal } from "./time";
import { resolveIntakeLocation } from "./website-requests";

const REPLAY_WINDOW_MS = 5 * 60 * 1000;

export type OpeningDay = {
  datum: string;
  closed: boolean;
  von: string | null;
  bis: string | null;
};

function payloadHash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const next = new Date(Date.UTC(year!, month! - 1, day! + days));
  return next.toISOString().slice(0, 10);
}

async function isClosedOn(tx: Tx, locationId: string, localDate: string): Promise<boolean> {
  const found = await rows<{ id: string }>(
    tx,
    sql`
      select id from closures
      where location_id = ${locationId}
        and starts_on <= ${localDate}::date
        and ends_on >= ${localDate}::date
      limit 1
    `,
  );
  return found.length > 0;
}

export async function readPublicOpeningDays(args: {
  from: string;
  to: string;
}): Promise<OpeningDay[]> {
  if (!isCalendarDate(args.from) || !isCalendarDate(args.to) || args.to < args.from) {
    throw new AppError("validation", "range");
  }
  if (addDays(args.from, 366) < args.to) {
    throw new AppError("validation", "range");
  }
  const location = await resolveIntakeLocation();
  if (!location) throw new AppError("not_found", "location");

  return withTenant(location.tenantId, async (tx) => {
    const days: OpeningDay[] = [];
    for (let cursor = args.from; cursor <= args.to; cursor = addDays(cursor, 1)) {
      if (await isClosedOn(tx, location.locationId, cursor)) {
        days.push({ datum: cursor, closed: true, von: null, bis: null });
        continue;
      }
      const opening = publicOpening(cursor);
      if (!opening) {
        days.push({ datum: cursor, closed: true, von: null, bis: null });
        continue;
      }
      days.push({ datum: cursor, closed: false, von: opening.opensAt, bis: opening.closesAt });
    }
    return days;
  });
}

async function packageIdFor(
  tx: Tx,
  locationId: string,
  code: "comfort" | "deluxe",
): Promise<string | null> {
  const found = await rows<{ id: string }>(
    tx,
    sql`
      select id from packages
      where location_id = ${locationId}
        and status = 'active'
        and public_code = ${code}
      limit 1
    `,
  );
  return found[0]?.id ?? null;
}

async function windowHasTable(args: {
  tx: Tx;
  locationId: string;
  packageId: string;
  localDate: string;
  zeitfenster: string;
  kinder: number;
  erwachsene: number;
  planFloor: PlanFloor;
}): Promise<boolean> {
  try {
    const loaded = await loadBookingContext(args.tx, args.locationId, args.packageId, args.localDate);
    if (loaded.closed) return false;
    const localTime = windowStart(args.zeitfenster);
    const start = parseVenueLocal(args.localDate, localTime, loaded.rule.timezone);
    const end = start.plus({ minutes: windowMinutes(args.zeitfenster) });
    if (end.toISODate() !== start.toISODate()) return false;
    const occupancyStart = start.minus({ minutes: loaded.rule.bufferBefore });
    const occupancyEnd = end.plus({ minutes: loaded.rule.bufferAfter });
    const prepared = await prepareSeating({
      tx: args.tx,
      locationId: args.locationId,
      serviceDate: args.localDate,
      timeZone: loaded.rule.timezone,
      now: new Date(),
      plan: args.planFloor,
      focus: {
        id: randomUUID(),
        children: args.kinder + args.erwachsene,
        start: occupancyStart.toUTC().toISO() ?? occupancyStart.toJSDate().toISOString(),
        end: occupancyEnd.toUTC().toISO() ?? occupancyEnd.toJSDate().toISOString(),
        modules: [],
        revise: false,
      },
      anchorStart: occupancyStart.toJSDate(),
      anchorEnd: occupancyEnd.toJSDate(),
    });
    return prepared.ok;
  } catch (error) {
    if (error instanceof AppError && (error.code === "not_found" || error.code === "incomplete_rules")) {
      return true;
    }
    throw error;
  }
}

export async function readBirthdayWindows(args: {
  datum: string;
  kinder: number;
  paket: "comfort" | "deluxe";
  today: string;
  planFloor: PlanFloor;
}): Promise<{ datum: string; closed: boolean; times: string[] }> {
  if (!isCalendarDate(args.datum) || args.datum < args.today) {
    throw new AppError("validation", "datum");
  }
  if (!Number.isInteger(args.kinder) || args.kinder < 3 || args.kinder > 60) {
    throw new AppError("validation", "kinder");
  }
  const location = await resolveIntakeLocation();
  if (!location) throw new AppError("not_found", "location");

  return withTenant(location.tenantId, async (tx) => {
    await bumpRate(tx, location.tenantId, `website-zeiten:${location.locationId}`, 300);
    if (await isClosedOn(tx, location.locationId, args.datum)) {
      return { datum: args.datum, closed: true, times: [] };
    }
    const calendar = birthdaySlotLabels(args.datum);
    if (calendar.length === 0) {
      return { datum: args.datum, closed: true, times: [] };
    }
    const packageId = await packageIdFor(tx, location.locationId, args.paket);
    if (!packageId) {
      return { datum: args.datum, closed: false, times: calendar };
    }
    const times: string[] = [];
    for (const zeitfenster of calendar) {
      const free = await windowHasTable({
        tx,
        locationId: location.locationId,
        packageId,
        localDate: args.datum,
        zeitfenster,
        kinder: args.kinder,
        erwachsene: 0,
        planFloor: args.planFloor,
      });
      if (free) times.push(zeitfenster);
    }
    return { datum: args.datum, closed: false, times };
  });
}

type StoreResult =
  | { ok: true; status: "angefragt"; replayed: boolean }
  | { ok: false; error: "conflict"; times: string[] };

async function findReplay(
  tx: Tx,
  table: "website_booking_requests" | "website_applications",
  locationId: string,
  idempotencyKey: string | null,
  hash: string,
): Promise<boolean> {
  if (idempotencyKey) {
    const byKey = await rows<{ payload_hash: string | null }>(
      tx,
      table === "website_booking_requests"
        ? sql`
            select payload_hash from website_booking_requests
            where location_id = ${locationId} and idempotency_key = ${idempotencyKey}
            limit 1
          `
        : sql`
            select payload_hash from website_applications
            where location_id = ${locationId} and idempotency_key = ${idempotencyKey}
            limit 1
          `,
    );
    if (byKey[0]) {
      if (byKey[0].payload_hash && byKey[0].payload_hash !== hash) {
        throw new AppError("idempotency_mismatch", "idempotency_mismatch");
      }
      return true;
    }
  }
  const since = new Date(Date.now() - REPLAY_WINDOW_MS).toISOString();
  const byHash = await rows<{ id: string }>(
    tx,
    table === "website_booking_requests"
      ? sql`
          select id from website_booking_requests
          where location_id = ${locationId}
            and payload_hash = ${hash}
            and received_at >= ${since}::timestamptz
          limit 1
        `
      : sql`
          select id from website_applications
          where location_id = ${locationId}
            and payload_hash = ${hash}
            and received_at >= ${since}::timestamptz
          limit 1
        `,
  );
  return byHash.length > 0;
}

export async function storePublicBirthday(args: {
  booking: WebsiteBirthday;
  idempotencyKey: string | null;
  planFloor: PlanFloor;
}): Promise<StoreResult> {
  const location = await resolveIntakeLocation();
  if (!location) throw new AppError("not_found", "location");
  const hash = payloadHash(args.booking);

  return withTenant(location.tenantId, async (tx) => {
    await bumpRate(tx, location.tenantId, `website-buchungen:${location.locationId}`, 60);
    if (await findReplay(tx, "website_booking_requests", location.locationId, args.idempotencyKey, hash)) {
      return { ok: true, status: "angefragt", replayed: true };
    }

    const packageId = await packageIdFor(tx, location.locationId, args.booking.paket);
    if (packageId) {
      const free = await windowHasTable({
        tx,
        locationId: location.locationId,
        packageId,
        localDate: args.booking.datum,
        zeitfenster: args.booking.zeitfenster,
        kinder: args.booking.kinder,
        erwachsene: args.booking.erwachsene,
        planFloor: args.planFloor,
      });
      if (!free) {
        const windows = await readBirthdayWindowsInTx(tx, {
          locationId: location.locationId,
          datum: args.booking.datum,
          kinder: args.booking.kinder,
          paket: args.booking.paket,
          planFloor: args.planFloor,
        });
        return { ok: false, error: "conflict", times: windows.times };
      }
    }

    try {
      await tx.execute(sql`
        insert into website_booking_requests (
          tenant_id, location_id, kind, status, payload, idempotency_key, payload_hash
        )
        values (
          ${location.tenantId}, ${location.locationId}, 'geburtstag', 'angefragt',
          ${JSON.stringify(args.booking)}::jsonb, ${args.idempotencyKey}, ${hash}
        )
      `);
    } catch (error) {
      if (pgCode(error) === "23505" && args.idempotencyKey) {
        return { ok: true, status: "angefragt", replayed: true };
      }
      throw error;
    }
    return { ok: true, status: "angefragt", replayed: false };
  });
}

async function readBirthdayWindowsInTx(
  tx: Tx,
  args: {
    locationId: string;
    datum: string;
    kinder: number;
    paket: "comfort" | "deluxe";
    planFloor: PlanFloor;
  },
): Promise<{ times: string[] }> {
  if (await isClosedOn(tx, args.locationId, args.datum)) return { times: [] };
  const calendar = birthdaySlotLabels(args.datum);
  const packageId = await packageIdFor(tx, args.locationId, args.paket);
  if (!packageId) return { times: calendar };
  const times: string[] = [];
  for (const zeitfenster of calendar) {
    const free = await windowHasTable({
      tx,
      locationId: args.locationId,
      packageId,
      localDate: args.datum,
      zeitfenster,
      kinder: args.kinder,
      erwachsene: 0,
      planFloor: args.planFloor,
    });
    if (free) times.push(zeitfenster);
  }
  return { times };
}

export async function storePublicKita(args: {
  booking: WebsiteKita;
  idempotencyKey: string | null;
}): Promise<StoreResult> {
  const location = await resolveIntakeLocation();
  if (!location) throw new AppError("not_found", "location");
  const hash = payloadHash(args.booking);

  return withTenant(location.tenantId, async (tx) => {
    await bumpRate(tx, location.tenantId, `website-buchungen:${location.locationId}`, 60);
    if (await findReplay(tx, "website_booking_requests", location.locationId, args.idempotencyKey, hash)) {
      return { ok: true, status: "angefragt", replayed: true };
    }
    try {
      await tx.execute(sql`
        insert into website_booking_requests (
          tenant_id, location_id, kind, status, payload, idempotency_key, payload_hash
        )
        values (
          ${location.tenantId}, ${location.locationId}, 'kita', 'angefragt',
          ${JSON.stringify(args.booking)}::jsonb, ${args.idempotencyKey}, ${hash}
        )
      `);
    } catch (error) {
      if (pgCode(error) === "23505" && args.idempotencyKey) {
        return { ok: true, status: "angefragt", replayed: true };
      }
      throw error;
    }
    return { ok: true, status: "angefragt", replayed: false };
  });
}

export async function storePublicApplication(args: {
  application: WebsiteApplication;
  idempotencyKey: string | null;
}): Promise<{ ok: true; status: "eingegangen"; replayed: boolean }> {
  const location = await resolveIntakeLocation();
  if (!location) throw new AppError("not_found", "location");
  const hash = payloadHash(args.application);

  return withTenant(location.tenantId, async (tx) => {
    await bumpRate(tx, location.tenantId, `website-bewerbungen:${location.locationId}`, 60);
    if (await findReplay(tx, "website_applications", location.locationId, args.idempotencyKey, hash)) {
      return { ok: true, status: "eingegangen", replayed: true };
    }
    try {
      await tx.execute(sql`
        insert into website_applications (
          tenant_id, location_id, status, payload, idempotency_key, payload_hash
        )
        values (
          ${location.tenantId}, ${location.locationId}, 'eingegangen',
          ${JSON.stringify(args.application)}::jsonb, ${args.idempotencyKey}, ${hash}
        )
      `);
    } catch (error) {
      if (pgCode(error) === "23505" && args.idempotencyKey) {
        return { ok: true, status: "eingegangen", replayed: true };
      }
      throw error;
    }
    return { ok: true, status: "eingegangen", replayed: false };
  });
}
