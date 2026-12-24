import { createHash, randomUUID } from "node:crypto";
import {
  AppError,
  birthdaySlotLabels,
  birthdayWindows,
  isCalendarDate,
  isMondayToFriday,
  kitaTimeWindow,
  publicOpening,
  websiteWindowLabel,
  windowEnd,
  windowMinutes,
  windowStart,
  type ClockWindow,
  type WebsiteApplication,
  type WebsiteBirthday,
  type WebsiteKita,
} from "@masulino/contracts";
import type { ActorContext } from "@masulino/core";
import { pgCode, rows, withTenant, type Tx } from "@masulino/database";
import { sql } from "drizzle-orm";
import { bumpRate, loadBookingContext } from "./context";
import { enqueueApplicationReceived, enqueueWebsiteRequestReceived } from "./delivery";
import { prepareSeating, seatLabel, type PlanFloor, type SeatParty, type SeatPlan } from "./floor-seat";
import { readIntakeRules, readIntakeSettings } from "./intake-settings";
import { parseVenueLocal } from "./time";
import {
  acceptWebsiteRequest,
  intakeActor,
  listWebsiteRequests,
  resolveIntakeLocation,
} from "./website-requests";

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

/** A unique violation aborts the transaction until the savepoint is restored. */
async function insertReturningId(tx: Tx, statement: ReturnType<typeof sql>): Promise<string | null> {
  await tx.execute(sql`savepoint intake_insert`);
  try {
    const found = await rows<{ id: string }>(tx, statement);
    await tx.execute(sql`release savepoint intake_insert`);
    return found[0]?.id ?? null;
  } catch (error) {
    await tx.execute(sql`rollback to savepoint intake_insert`);
    if (pgCode(error) === "23505") return null;
    throw error;
  }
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

type WindowSeat =
  | { free: true; party: SeatParty | null; plan: SeatPlan | null }
  | { free: false };

async function windowSeat(args: {
  tx: Tx;
  locationId: string;
  packageId: string;
  localDate: string;
  zeitfenster: string;
  kinder: number;
  kleinkinder: number;
  erwachsene: number;
  planFloor: PlanFloor;
  focusId?: string;
  held?: SeatParty[];
}): Promise<WindowSeat> {
  try {
    const loaded = await loadBookingContext(args.tx, args.locationId, args.packageId, args.localDate);
    if (loaded.closed) return { free: false };
    const localTime = windowStart(args.zeitfenster);
    const start = parseVenueLocal(args.localDate, localTime, loaded.rule.timezone);
    const end = start.plus({ minutes: windowMinutes(args.zeitfenster) });
    if (end.toISODate() !== start.toISODate()) return { free: false };
    const occupancyStart = start.minus({ minutes: loaded.rule.bufferBefore });
    const occupancyEnd = end.plus({ minutes: loaded.rule.bufferAfter });
    const focus: SeatParty = {
      id: args.focusId ?? randomUUID(),
      seatKey: args.focusId,
      children: args.kinder + args.kleinkinder + args.erwachsene,
      start: occupancyStart.toUTC().toISO() ?? occupancyStart.toJSDate().toISOString(),
      end: occupancyEnd.toUTC().toISO() ?? occupancyEnd.toJSDate().toISOString(),
      modules: [],
      revise: false,
    };
    const prepared = await prepareSeating({
      tx: args.tx,
      locationId: args.locationId,
      serviceDate: args.localDate,
      timeZone: loaded.rule.timezone,
      now: new Date(),
      plan: args.planFloor,
      focus,
      held: args.held,
      anchorStart: occupancyStart.toJSDate(),
      anchorEnd: occupancyEnd.toJSDate(),
    });
    if (!prepared.ok) return { free: false };
    const assignment = prepared.prepared.plan.assignments.find((row) => row.id === focus.id);
    return {
      free: true,
      party: { ...focus, modules: assignment?.modules ?? [] },
      plan: prepared.prepared.plan,
    };
  } catch (error) {
    if (error instanceof AppError && (error.code === "not_found" || error.code === "incomplete_rules")) {
      return { free: true, party: null, plan: null };
    }
    throw error;
  }
}

async function windowHasTable(args: {
  tx: Tx;
  locationId: string;
  packageId: string;
  localDate: string;
  zeitfenster: string;
  kinder: number;
  kleinkinder: number;
  erwachsene: number;
  planFloor: PlanFloor;
}): Promise<boolean> {
  return (await windowSeat(args)).free;
}

export async function readBirthdayWindows(args: {
  datum: string;
  kinder: number;
  kleinkinder?: number;
  erwachsene?: number;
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
        kleinkinder: args.kleinkinder ?? 0,
        erwachsene: args.erwachsene ?? 0,
        planFloor: args.planFloor,
      });
      if (free) times.push(zeitfenster);
    }
    return { datum: args.datum, closed: false, times };
  });
}

const floorTableName = /^Tisch (\d+)$/;

export type FreeTable = {
  tisch: number;
  plaetze: number;
};

export type FreeTablesResult = {
  datum: string;
  zeitfenster: string;
  closed: boolean;
  freieTische: number;
  freiePlaetze: number;
  tische: FreeTable[];
};

/** Birthday windows for the date, plus the Kita window on Monday to Friday. */
export function offeredTableWindows(datum: string): string[] {
  if (!isCalendarDate(datum)) return [];
  const labels = birthdaySlotLabels(datum);
  if (isMondayToFriday(datum) && !labels.includes(kitaTimeWindow)) labels.push(kitaTimeWindow);
  return labels;
}

function closedTables(datum: string, zeitfenster: string): FreeTablesResult {
  return { datum, zeitfenster, closed: true, freieTische: 0, freiePlaetze: 0, tische: [] };
}

function isOccupied(value: unknown): boolean {
  return value === true || value === "t" || value === "true" || value === 1;
}

export async function readFreeTables(args: {
  datum: string;
  zeitfenster: string;
  today: string;
}): Promise<FreeTablesResult> {
  if (!isCalendarDate(args.datum) || args.datum < args.today) {
    throw new AppError("validation", "datum");
  }
  if (!offeredTableWindows(args.datum).includes(args.zeitfenster)) {
    throw new AppError("validation", "zeitfenster");
  }
  const location = await resolveIntakeLocation();
  if (!location) throw new AppError("not_found", "location");

  return withTenant(location.tenantId, async (tx) => {
    await bumpRate(tx, location.tenantId, `website-tische:${location.locationId}`, 300);
    if (await isClosedOn(tx, location.locationId, args.datum)) {
      return closedTables(args.datum, args.zeitfenster);
    }
    const zones = await rows<{ timezone: string }>(
      tx,
      sql`select timezone from locations where id = ${location.locationId} and status = 'active'`,
    );
    const timezone = zones[0]?.timezone;
    if (!timezone) throw new AppError("not_found", "location");

    const start = parseVenueLocal(args.datum, windowStart(args.zeitfenster), timezone);
    const end = start.plus({ minutes: windowMinutes(args.zeitfenster) });
    if (end.toISODate() !== start.toISODate()) throw new AppError("validation", "zeitfenster");
    const startIso = start.toUTC().toISO() ?? start.toJSDate().toISOString();
    const endIso = end.toUTC().toISO() ?? end.toJSDate().toISOString();

    const found = await rows<{ name: string; capacity_children: number; belegt: unknown }>(
      tx,
      sql`
        select res.name, res.capacity_children,
          exists (
            select 1
            from allocations a
            join reservations r on r.id = a.reservation_id
            where a.resource_id = res.id
              and r.location_id = ${location.locationId}
              and r.status = 'confirmed'
              and a.occupancy && tstzrange(${startIso}::timestamptz, ${endIso}::timestamptz, '[)')
          ) as belegt
        from resources res
        where res.location_id = ${location.locationId}
          and res.status = 'active'
      `,
    );

    const byTable = new Map<number, { plaetze: number; belegt: boolean }>();
    for (const row of found) {
      const match = floorTableName.exec(row.name.trim());
      if (!match) continue;
      const tisch = Number(match[1]);
      if (!Number.isInteger(tisch) || tisch < 1 || tisch > 14) continue;
      const plaetze = Number(row.capacity_children);
      if (!Number.isInteger(plaetze) || plaetze < 0) continue;
      const current = byTable.get(tisch);
      const belegt = isOccupied(row.belegt);
      if (!current) {
        byTable.set(tisch, { plaetze, belegt });
        continue;
      }
      current.belegt = current.belegt || belegt;
      if (!belegt) current.plaetze = plaetze;
    }
    if (byTable.size === 0) throw new AppError("not_found", "tables");

    const tische: FreeTable[] = [...byTable.entries()]
      .filter(([, table]) => !table.belegt)
      .map(([tisch, table]) => ({ tisch, plaetze: table.plaetze }))
      .sort((left, right) => left.tisch - right.tisch);
    const freiePlaetze = tische.reduce((sum, table) => sum + table.plaetze, 0);
    return {
      datum: args.datum,
      zeitfenster: args.zeitfenster,
      closed: false,
      freieTische: tische.length,
      freiePlaetze,
      tische,
    };
  });
}

export type TableArt = "geburtstag" | "kita";

export type MonthSlot = {
  zeitfenster: string;
  freieTische: number;
};

export type MonthDay = {
  datum: string;
  closed: boolean;
  slots: MonthSlot[];
};

export type FreeTablesMonthResult = {
  monat: string;
  art: TableArt;
  tischeGesamt: number;
  tage: MonthDay[];
};

export function isTableMonth(value: string): boolean {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return false;
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

export function isTableArt(value: string): value is TableArt {
  return value === "geburtstag" || value === "kita";
}

function monthLastDay(monat: string): string {
  const [yearText, monthText] = monat.split("-");
  const last = new Date(Date.UTC(Number(yearText), Number(monthText), 0)).getUTCDate();
  return `${monat}-${String(last).padStart(2, "0")}`;
}

/** Birthday windows for the overview. Weekend and holiday days already have two slots. */
export function monthSlotWindows(datum: string, art: TableArt): ClockWindow[] {
  if (!isCalendarDate(datum)) return [];
  if (art === "kita") {
    if (!isMondayToFriday(datum)) return [];
    return [{ start: windowStart(kitaTimeWindow), end: windowEnd(kitaTimeWindow) }];
  }
  return birthdayWindows(datum);
}

function instantMs(value: Date | string): number | null {
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function overlaps(leftStart: number, leftEnd: number, rightStart: number, rightEnd: number): boolean {
  return leftStart < rightEnd && rightStart < leftEnd;
}

export async function readFreeTablesMonth(args: {
  monat: string;
  art: TableArt;
  today: string;
}): Promise<FreeTablesMonthResult> {
  if (!isTableMonth(args.monat) || !isTableArt(args.art) || !isCalendarDate(args.today)) {
    throw new AppError("validation", "monat");
  }
  const location = await resolveIntakeLocation();
  if (!location) throw new AppError("not_found", "location");

  const startOfMonth = `${args.monat}-01`;
  const endOfMonth = monthLastDay(args.monat);
  const from = args.today > startOfMonth ? args.today : startOfMonth;

  return withTenant(location.tenantId, async (tx) => {
    await bumpRate(tx, location.tenantId, `website-tische-monat:${location.locationId}`, 300);
    const zones = await rows<{ timezone: string }>(
      tx,
      sql`select timezone from locations where id = ${location.locationId} and status = 'active'`,
    );
    const timezone = zones[0]?.timezone;
    if (!timezone) throw new AppError("not_found", "location");

    const names = await rows<{ name: string }>(
      tx,
      sql`
        select name from resources
        where location_id = ${location.locationId} and status = 'active'
      `,
    );
    const tables = new Set<number>();
    for (const row of names) {
      const match = floorTableName.exec(row.name.trim());
      if (!match) continue;
      const tisch = Number(match[1]);
      if (Number.isInteger(tisch) && tisch >= 1 && tisch <= 14) tables.add(tisch);
    }
    if (tables.size === 0) throw new AppError("not_found", "tables");

    const empty: FreeTablesMonthResult = {
      monat: args.monat,
      art: args.art,
      tischeGesamt: tables.size,
      tage: [],
    };
    if (from > endOfMonth) return empty;

    const closures = await rows<{ starts_on: string; ends_on: string }>(
      tx,
      sql`
        select starts_on::text as starts_on, ends_on::text as ends_on
        from closures
        where location_id = ${location.locationId}
          and starts_on <= ${endOfMonth}::date
          and ends_on >= ${from}::date
      `,
    );
    const rangeStart = parseVenueLocal(from, "00:00", timezone).minus({ hours: 18 }).toUTC().toISO();
    const rangeEnd = parseVenueLocal(endOfMonth, "00:00", timezone).plus({ days: 1, hours: 18 }).toUTC().toISO();
    if (!rangeStart || !rangeEnd) throw new AppError("validation", "monat");
    const occupied = await rows<{ name: string; occ_start: Date | string; occ_end: Date | string }>(
      tx,
      sql`
        select res.name, lower(a.occupancy) as occ_start, upper(a.occupancy) as occ_end
        from allocations a
        join reservations r on r.id = a.reservation_id
        join resources res on res.id = a.resource_id
        where r.location_id = ${location.locationId}
          and r.status = 'confirmed'
          and res.status = 'active'
          and a.occupancy && tstzrange(${rangeStart}::timestamptz, ${rangeEnd}::timestamptz, '[)')
      `,
    );
    const byTable = new Map<number, Array<{ startMs: number; endMs: number }>>();
    for (const row of occupied) {
      const match = floorTableName.exec(row.name.trim());
      if (!match) continue;
      const tisch = Number(match[1]);
      if (!tables.has(tisch)) continue;
      const startMs = instantMs(row.occ_start);
      const endMs = instantMs(row.occ_end);
      if (startMs === null || endMs === null) continue;
      const intervals = byTable.get(tisch) ?? [];
      intervals.push({ startMs, endMs });
      byTable.set(tisch, intervals);
    }

    const tage: MonthDay[] = [];
    for (let cursor = from; cursor <= endOfMonth; cursor = addDays(cursor, 1)) {
      const closed = closures.some((row) => row.starts_on.slice(0, 10) <= cursor && cursor <= row.ends_on.slice(0, 10));
      if (closed) {
        tage.push({ datum: cursor, closed: true, slots: [] });
        continue;
      }
      const slots = monthSlotWindows(cursor, args.art).map((window) => {
        const label = websiteWindowLabel(window);
        const start = parseVenueLocal(cursor, window.start, timezone);
        const end = start.plus({ minutes: windowMinutes(label) });
        const startMs = start.toMillis();
        const endMs = end.toMillis();
        let taken = 0;
        for (const tisch of tables) {
          const intervals = byTable.get(tisch);
          if (intervals?.some((item) => overlaps(item.startMs, item.endMs, startMs, endMs))) taken += 1;
        }
        return { zeitfenster: label, freieTische: tables.size - taken };
      });
      tage.push({ datum: cursor, closed: false, slots });
    }
    return { ...empty, tage };
  });
}

type StoreResult =
  | { ok: true; status: "angefragt" | "angenommen"; replayed: boolean; reference?: string }
  | { ok: false; error: "conflict"; times: string[] };

type RequestReplay = {
  id: string;
  status: string;
  reservation_id: string | null;
};

async function findReplay(
  tx: Tx,
  table: "website_booking_requests" | "website_applications",
  locationId: string,
  idempotencyKey: string | null,
  hash: string,
): Promise<boolean> {
  if (table === "website_booking_requests") {
    return (await findRequestReplay(tx, locationId, idempotencyKey, hash)) !== null;
  }
  if (idempotencyKey) {
    const byKey = await rows<{ payload_hash: string | null }>(
      tx,
      sql`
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
    sql`
      select id from website_applications
      where location_id = ${locationId}
        and payload_hash = ${hash}
        and received_at >= ${since}::timestamptz
      limit 1
    `,
  );
  return byHash.length > 0;
}

async function findRequestReplay(
  tx: Tx,
  locationId: string,
  idempotencyKey: string | null,
  hash: string,
): Promise<RequestReplay | null> {
  if (idempotencyKey) {
    const byKey = await rows<RequestReplay & { payload_hash: string | null }>(
      tx,
      sql`
        select id::text as id, status, reservation_id::text as reservation_id, payload_hash
        from website_booking_requests
        where location_id = ${locationId} and idempotency_key = ${idempotencyKey}
        limit 1
      `,
    );
    if (byKey[0]) {
      if (byKey[0].payload_hash && byKey[0].payload_hash !== hash) {
        throw new AppError("idempotency_mismatch", "idempotency_mismatch");
      }
      return byKey[0];
    }
  }
  const since = new Date(Date.now() - REPLAY_WINDOW_MS).toISOString();
  const byHash = await rows<RequestReplay>(
    tx,
    sql`
      select id::text as id, status, reservation_id::text as reservation_id
      from website_booking_requests
      where location_id = ${locationId}
        and payload_hash = ${hash}
        and received_at >= ${since}::timestamptz
      limit 1
    `,
  );
  return byHash[0] ?? null;
}

async function replayResult(tx: Tx, replay: RequestReplay): Promise<StoreResult> {
  if (replay.status === "angenommen" && replay.reservation_id) {
    const found = await rows<{ reference: string }>(
      tx,
      sql`select reference from reservations where id = ${replay.reservation_id}`,
    );
    return {
      ok: true,
      status: "angenommen",
      replayed: true,
      reference: found[0]?.reference,
    };
  }
  return { ok: true, status: "angefragt", replayed: true };
}

async function maybeAutoAccept(args: {
  tenantId: string;
  locationId: string;
  requestId: string;
  planFloor: PlanFloor;
  preparationTasks: string[];
}): Promise<StoreResult | null> {
  try {
    const actor = await intakeActor(args.tenantId, args.locationId);
    const accepted = await acceptWebsiteRequest({
      actor,
      locationId: args.locationId,
      requestId: args.requestId,
      planFloor: args.planFloor,
      preparationTasks: args.preparationTasks,
      correlationId: randomUUID(),
    });
    if (!accepted.ok) return null;
    return { ok: true, status: "angenommen", replayed: false, reference: accepted.reference };
  } catch {
    return null;
  }
}

async function groupPackageId(tx: Tx, locationId: string): Promise<string | null> {
  const found = await rows<{ id: string }>(
    tx,
    sql`
      select id from packages
      where location_id = ${locationId} and status = 'active' and public_code = 'gruppenbesuch'
      limit 1
    `,
  );
  return found[0]?.id ?? null;
}

export async function storePublicBirthday(args: {
  booking: WebsiteBirthday;
  idempotencyKey: string | null;
  planFloor: PlanFloor;
  preparationTasks?: string[];
}): Promise<StoreResult> {
  const location = await resolveIntakeLocation();
  if (!location) throw new AppError("not_found", "location");
  const hash = payloadHash(args.booking);

  const stored = await withTenant(location.tenantId, async (tx) => {
    await bumpRate(tx, location.tenantId, `website-buchungen:${location.locationId}`, 60);
    const replay = await findRequestReplay(tx, location.locationId, args.idempotencyKey, hash);
    if (replay) return { kind: "done" as const, result: await replayResult(tx, replay) };

    const rules = await readIntakeRules(tx, location.locationId);
    const autoAccept = rules.autoAccept && rules.acceptBirthday;
    const packageId = await packageIdFor(tx, location.locationId, args.booking.paket);
    let free = true;
    if (packageId) {
      free = await windowHasTable({
        tx,
        locationId: location.locationId,
        packageId,
        localDate: args.booking.datum,
        zeitfenster: args.booking.zeitfenster,
        kinder: args.booking.kinder,
        kleinkinder: args.booking.kleinkinder,
        erwachsene: args.booking.erwachsene,
        planFloor: args.planFloor,
      });
      if (!free && (!autoAccept || !rules.keepFull)) {
        const windows = await readBirthdayWindowsInTx(tx, {
          locationId: location.locationId,
          datum: args.booking.datum,
          kinder: args.booking.kinder,
          kleinkinder: args.booking.kleinkinder,
          erwachsene: args.booking.erwachsene,
          paket: args.booking.paket,
          planFloor: args.planFloor,
        });
        return { kind: "done" as const, result: { ok: false as const, error: "conflict" as const, times: windows.times } };
      }
    }

    const requestId = await insertReturningId(
      tx,
      sql`
        insert into website_booking_requests (
          tenant_id, location_id, kind, status, payload, idempotency_key, payload_hash
        )
        values (
          ${location.tenantId}, ${location.locationId}, 'geburtstag', 'angefragt',
          ${JSON.stringify(args.booking)}::jsonb, ${args.idempotencyKey}, ${hash}
        )
        returning id::text as id
      `,
    );
    if (!requestId) {
      const again = await findRequestReplay(tx, location.locationId, args.idempotencyKey, hash);
      if (again) return { kind: "done" as const, result: await replayResult(tx, again) };
      return { kind: "done" as const, result: { ok: true as const, status: "angefragt" as const, replayed: true } };
    }
    await enqueueWebsiteRequestReceived(tx, {
      tenantId: location.tenantId,
      requestId,
      booking: args.booking,
    });
    return { kind: "stored" as const, requestId, autoAccept, free };
  });

  if (stored.kind === "done") return stored.result;
  if (stored.autoAccept && stored.free) {
    const accepted = await maybeAutoAccept({
      tenantId: location.tenantId,
      locationId: location.locationId,
      requestId: stored.requestId,
      planFloor: args.planFloor,
      preparationTasks: args.preparationTasks ?? [],
    });
    if (accepted) return accepted;
  }
  return { ok: true, status: "angefragt", replayed: false };
}

async function readBirthdayWindowsInTx(
  tx: Tx,
  args: {
    locationId: string;
    datum: string;
    kinder: number;
    kleinkinder?: number;
    erwachsene?: number;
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
      kleinkinder: args.kleinkinder ?? 0,
      erwachsene: args.erwachsene ?? 0,
      planFloor: args.planFloor,
    });
    if (free) times.push(zeitfenster);
  }
  return { times };
}

export async function storePublicKita(args: {
  booking: WebsiteKita;
  idempotencyKey: string | null;
  planFloor: PlanFloor;
  preparationTasks?: string[];
}): Promise<StoreResult> {
  const location = await resolveIntakeLocation();
  if (!location) throw new AppError("not_found", "location");
  const hash = payloadHash(args.booking);

  const stored = await withTenant(location.tenantId, async (tx) => {
    await bumpRate(tx, location.tenantId, `website-buchungen:${location.locationId}`, 60);
    const replay = await findRequestReplay(tx, location.locationId, args.idempotencyKey, hash);
    if (replay) return { kind: "done" as const, result: await replayResult(tx, replay) };

    const rules = await readIntakeRules(tx, location.locationId);
    const autoAccept = rules.autoAccept && rules.acceptKita;
    let free = true;
    if (autoAccept) {
      const packageId = await groupPackageId(tx, location.locationId);
      if (packageId) {
        free = await windowHasTable({
          tx,
          locationId: location.locationId,
          packageId,
          localDate: args.booking.wunschtermin,
          zeitfenster: kitaTimeWindow,
          kinder: args.booking.kinder,
          kleinkinder: 0,
          erwachsene: args.booking.paedagogen + args.booking.begleitpersonen,
          planFloor: args.planFloor,
        });
      }
      if (!free && !rules.keepFull) {
        return { kind: "done" as const, result: { ok: false as const, error: "conflict" as const, times: [] } };
      }
    }

    const requestId = await insertReturningId(
      tx,
      sql`
        insert into website_booking_requests (
          tenant_id, location_id, kind, status, payload, idempotency_key, payload_hash
        )
        values (
          ${location.tenantId}, ${location.locationId}, 'kita', 'angefragt',
          ${JSON.stringify(args.booking)}::jsonb, ${args.idempotencyKey}, ${hash}
        )
        returning id::text as id
      `,
    );
    if (!requestId) {
      const again = await findRequestReplay(tx, location.locationId, args.idempotencyKey, hash);
      if (again) return { kind: "done" as const, result: await replayResult(tx, again) };
      return { kind: "done" as const, result: { ok: true as const, status: "angefragt" as const, replayed: true } };
    }
    await enqueueWebsiteRequestReceived(tx, {
      tenantId: location.tenantId,
      requestId,
      booking: args.booking,
    });
    return { kind: "stored" as const, requestId, autoAccept, free };
  });

  if (stored.kind === "done") return stored.result;
  if (stored.autoAccept && stored.free) {
    const accepted = await maybeAutoAccept({
      tenantId: location.tenantId,
      locationId: location.locationId,
      requestId: stored.requestId,
      planFloor: args.planFloor,
      preparationTasks: args.preparationTasks ?? [],
    });
    if (accepted) return accepted;
  }
  return { ok: true, status: "angefragt", replayed: false };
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
    const applicationId = await insertReturningId(
      tx,
      sql`
        insert into website_applications (
          tenant_id, location_id, status, payload, idempotency_key, payload_hash
        )
        values (
          ${location.tenantId}, ${location.locationId}, 'eingegangen',
          ${JSON.stringify(args.application)}::jsonb, ${args.idempotencyKey}, ${hash}
        )
        returning id::text as id
      `,
    );
    if (applicationId) {
      await enqueueApplicationReceived(tx, {
        tenantId: location.tenantId,
        applicationId,
        application: args.application,
      });
    }
    return { ok: true, status: "eingegangen", replayed: !applicationId };
  });
}

export async function acceptOpenWebsiteRequests(args: {
  actor: ActorContext;
  locationId: string;
  planFloor: PlanFloor;
  preparationTasks: string[];
  /** When the switch has just been turned on, stored requests are checked even if the open-request rule is off. */
  includeStored?: boolean;
}): Promise<{ accepted: number; kept: number }> {
  const rules = await readIntakeSettings({ actor: args.actor, locationId: args.locationId });
  if (!rules.autoAccept || (!rules.acceptOpen && !args.includeStored)) return { accepted: 0, kept: 0 };
  const open = (await listWebsiteRequests({
    actor: args.actor,
    locationId: args.locationId,
    scope: "open",
  }))
    .filter((row) => row.status === "angefragt" || row.status === "bearbeitet")
    .slice()
    .reverse();

  let accepted = 0;
  let kept = 0;
  for (const row of open) {
    if (!row.payload) {
      kept += 1;
      continue;
    }
    if (row.payload.buchung === "geburtstag" && !rules.acceptBirthday) {
      kept += 1;
      continue;
    }
    if (row.payload.buchung === "kita" && !rules.acceptKita) {
      kept += 1;
      continue;
    }
    const free = await requestHasTable({
      actor: args.actor,
      locationId: args.locationId,
      payload: row.payload,
      planFloor: args.planFloor,
    });
    if (!free) {
      kept += 1;
      continue;
    }
    try {
      const result = await acceptWebsiteRequest({
        actor: args.actor,
        locationId: args.locationId,
        requestId: row.id,
        planFloor: args.planFloor,
        preparationTasks: args.preparationTasks,
        correlationId: randomUUID(),
      });
      if (result.ok) accepted += 1;
      else kept += 1;
    } catch (error) {
      if (error instanceof AppError && error.code === "rate_limited") break;
      kept += 1;
    }
  }
  return { accepted, kept };
}

async function requestHasTable(args: {
  actor: ActorContext;
  locationId: string;
  payload: WebsiteBirthday | WebsiteKita;
  planFloor: PlanFloor;
}): Promise<boolean> {
  return withTenant(args.actor.tenantId, async (tx) => {
    if (args.payload.buchung === "geburtstag") {
      const packageId = await packageIdFor(tx, args.locationId, args.payload.paket);
      if (!packageId) return true;
      return windowHasTable({
        tx,
        locationId: args.locationId,
        packageId,
        localDate: args.payload.datum,
        zeitfenster: args.payload.zeitfenster,
        kinder: args.payload.kinder,
        kleinkinder: args.payload.kleinkinder,
        erwachsene: args.payload.erwachsene,
        planFloor: args.planFloor,
      });
    }
    const packageId = await groupPackageId(tx, args.locationId);
    if (!packageId) return true;
    return windowHasTable({
      tx,
      locationId: args.locationId,
      packageId,
      localDate: args.payload.wunschtermin,
      zeitfenster: kitaTimeWindow,
      kinder: args.payload.kinder,
      kleinkinder: 0,
      erwachsene: args.payload.paedagogen + args.payload.begleitpersonen,
      planFloor: args.planFloor,
    });
  });
}

export type IntakePreviewRow = {
  id: string;
  kind: "geburtstag" | "kita";
  name: string;
  date: string;
  window: string;
  people: number;
  outcome: "buchung" | "anfrage";
  tables: number[];
  tableLabel: string;
};

function previewFacts(payload: WebsiteBirthday | WebsiteKita): {
  name: string;
  date: string;
  window: string;
  people: number;
} {
  if (payload.buchung === "geburtstag") {
    return {
      name: `${payload.vorname} ${payload.nachname}`,
      date: payload.datum,
      window: payload.zeitfenster,
      people: payload.kinder + payload.kleinkinder + payload.erwachsene,
    };
  }
  return {
    name: payload.einrichtung,
    date: payload.wunschtermin,
    window: payload.zeitfenster,
    people: payload.kinder + payload.paedagogen + payload.begleitpersonen,
  };
}

function tablesOf(modules: readonly { table: number }[]): number[] {
  const tables: number[] = [];
  for (const module of modules) {
    if (!tables.includes(module.table)) tables.push(module.table);
  }
  return tables;
}

function refreshHeld(held: SeatParty[], plan: SeatPlan | null): void {
  if (!plan) return;
  for (const party of held) {
    const assignment = plan.assignments.find((row) => row.id === party.id);
    if (assignment) party.modules = assignment.modules;
  }
}

/** Plans stored open requests without writing bookings or table allocations. */
export async function previewOpenWebsiteRequests(args: {
  actor: ActorContext;
  locationId: string;
  planFloor: PlanFloor;
  includeStored?: boolean;
}): Promise<IntakePreviewRow[]> {
  const rules = await readIntakeSettings({ actor: args.actor, locationId: args.locationId });
  if (!rules.autoAccept || (!rules.acceptOpen && !args.includeStored)) return [];
  const open = (
    await listWebsiteRequests({
      actor: args.actor,
      locationId: args.locationId,
      scope: "open",
    })
  )
    .filter((row) => row.status === "angefragt" || row.status === "bearbeitet")
    .slice()
    .reverse();

  const heldByDate = new Map<string, SeatParty[]>();
  const planByDate = new Map<string, SeatPlan>();
  const rowsOut: IntakePreviewRow[] = [];

  for (const row of open) {
    if (!row.payload) {
      rowsOut.push({
        id: row.id,
        kind: row.kind,
        name: "Unvollständige Anfrage",
        date: "",
        window: "",
        people: 0,
        outcome: "anfrage",
        tables: [],
        tableLabel: "",
      });
      continue;
    }
    const facts = previewFacts(row.payload);
    const blocked =
      (row.payload.buchung === "geburtstag" && !rules.acceptBirthday) ||
      (row.payload.buchung === "kita" && !rules.acceptKita);
    if (blocked) {
      rowsOut.push({
        id: row.id,
        kind: row.kind,
        ...facts,
        outcome: "anfrage",
        tables: [],
        tableLabel: "",
      });
      continue;
    }

    const payload = row.payload;
    const seated = await withTenant(args.actor.tenantId, async (tx) => {
      const held = heldByDate.get(facts.date) ?? [];
      if (payload.buchung === "geburtstag") {
        const packageId = await packageIdFor(tx, args.locationId, payload.paket);
        if (!packageId) return { free: true as const, party: null, plan: null };
        return windowSeat({
          tx,
          locationId: args.locationId,
          packageId,
          localDate: payload.datum,
          zeitfenster: payload.zeitfenster,
          kinder: payload.kinder,
          kleinkinder: payload.kleinkinder,
          erwachsene: payload.erwachsene,
          planFloor: args.planFloor,
          focusId: row.id,
          held,
        });
      }
      const packageId = await groupPackageId(tx, args.locationId);
      if (!packageId) return { free: true as const, party: null, plan: null };
      return windowSeat({
        tx,
        locationId: args.locationId,
        packageId,
        localDate: payload.wunschtermin,
        zeitfenster: kitaTimeWindow,
        kinder: payload.kinder,
        kleinkinder: 0,
        erwachsene: payload.paedagogen + payload.begleitpersonen,
        planFloor: args.planFloor,
        focusId: row.id,
        held,
      });
    });

    if (!seated.free) {
      rowsOut.push({
        id: row.id,
        kind: row.kind,
        ...facts,
        outcome: "anfrage",
        tables: [],
        tableLabel: "",
      });
      continue;
    }

    const held = heldByDate.get(facts.date) ?? [];
    if (seated.party) {
      refreshHeld(held, seated.plan);
      held.push(seated.party);
      heldByDate.set(facts.date, held);
      if (seated.plan) planByDate.set(facts.date, seated.plan);
    }
    const tables = tablesOf(seated.party?.modules ?? []);
    rowsOut.push({
      id: row.id,
      kind: row.kind,
      ...facts,
      outcome: "buchung",
      tables,
      tableLabel: seated.party ? seatLabel(seated.party.modules) : "",
    });
  }

  for (const row of rowsOut) {
    if (row.outcome !== "buchung") continue;
    const plan = planByDate.get(row.date);
    const assignment = plan?.assignments.find((item) => item.id === row.id);
    if (!assignment) continue;
    row.tables = tablesOf(assignment.modules);
    row.tableLabel = seatLabel(assignment.modules);
  }

  return rowsOut;
}
