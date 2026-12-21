import { createHash, randomBytes } from "node:crypto";
import { adultFlatRateMinor, AppError, birthdaySlotLabels, windowMinutes, windowStart } from "@masulino/contracts";
import { insertAudit } from "@masulino/core";
import { pgCode, rows, withPublic, withTenant, type Tx } from "@masulino/database";
import { sql } from "drizzle-orm";
import { DateTime } from "luxon";
import { loadBookingContext } from "./context";
import { enqueueRescheduled, replaceReminder } from "./delivery";
import { applySeating, prepareSeating, type PlanFloor } from "./floor-seat";
import { parseVenueLocal } from "./time";

export type GuestEditView = {
  reference: string;
  status: string;
  version: number;
  localDate: string;
  localTime: string;
  zeitfenster: string;
  childrenCount: number;
  toddlerCount: number;
  adultCount: number;
  packageCode: "comfort" | "deluxe" | "";
  packageName: string;
  adultFlatRate: boolean;
  honoreeFirstName: string;
  organizerName: string;
  editable: boolean;
  cutoffLabel: string;
};

function tokenHash(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export function guestEditCutoff(localDate: string, timezone: string): DateTime {
  return DateTime.fromISO(localDate, { zone: timezone }).minus({ days: 1 }).set({
    hour: 15,
    minute: 0,
    second: 0,
    millisecond: 0,
  });
}

export function guestEditOpen(localDate: string, timezone: string, now = new Date()): boolean {
  return DateTime.fromJSDate(now) < guestEditCutoff(localDate, timezone);
}

async function lookupEditToken(raw: string) {
  const found = await withPublic((tx) =>
    rows<{
      id: string;
      tenant_id: string;
      location_id: string;
      reservation_id: string;
      purpose: string;
      expires_at: Date | string;
      revoked_at: Date | string | null;
    }>(tx, sql`select * from app.lookup_booking_token(${tokenHash(raw)})`),
  );
  const row = found[0];
  if (!row || row.purpose !== "edit" || row.revoked_at) throw new AppError("not_found", "link");
  if (new Date(row.expires_at).getTime() <= Date.now()) throw new AppError("not_found", "expired");
  return row;
}

export async function issueEditToken(
  tx: Tx,
  input: { tenantId: string; locationId: string; reservationId: string; localDate: string; timezone: string },
): Promise<string> {
  await tx.execute(sql`
    update booking_access_tokens
    set revoked_at = now()
    where reservation_id = ${input.reservationId}
      and purpose = 'edit'
      and revoked_at is null
  `);
  const raw = randomBytes(32).toString("base64url");
  const expires = guestEditCutoff(input.localDate, input.timezone).toJSDate().toISOString();
  await tx.execute(sql`
    insert into booking_access_tokens (
      tenant_id, location_id, reservation_id, purpose, token_hash, expires_at
    ) values (
      ${input.tenantId}, ${input.locationId}, ${input.reservationId}, 'edit',
      ${tokenHash(raw)}, ${expires}::timestamptz
    )
  `);
  return raw;
}

function packageCodeOf(name: string): "comfort" | "deluxe" | "" {
  if (/deluxe/i.test(name)) return "deluxe";
  if (/comfort/i.test(name)) return "comfort";
  return "";
}

function windowLabelFor(localDate: string, localTime: string): string {
  const labels = birthdaySlotLabels(localDate);
  const match = labels.find((label) => windowStart(label) === localTime);
  return match ?? `${localTime} Uhr`;
}

async function viewFor(tx: Tx, reservationId: string): Promise<GuestEditView> {
  const found = await rows<{
    reference: string;
    status: string;
    version: number;
    local_date: string;
    starts_at: Date;
    children_count: number;
    toddler_count: number;
    adult_count: number;
    package_name_snapshot: string;
    adult_flat_rate: boolean;
    honoree_first_name: string | null;
    organizer_name: string;
    timezone: string;
  }>(
    tx,
    sql`
      select r.reference, r.status, r.version, r.local_date::text as local_date, r.starts_at,
             r.children_count, r.toddler_count, r.adult_count, r.package_name_snapshot,
             r.adult_flat_rate, r.honoree_first_name, r.organizer_name, l.timezone
      from reservations r
      join locations l on l.id = r.location_id
      where r.id = ${reservationId}
    `,
  );
  const row = found[0];
  if (!row) throw new AppError("not_found", "reservation");
  const localTime = DateTime.fromJSDate(new Date(row.starts_at)).setZone(row.timezone).toFormat("HH:mm");
  const cutoff = guestEditCutoff(row.local_date, row.timezone);
  return {
    reference: row.reference,
    status: row.status,
    version: row.version,
    localDate: row.local_date,
    localTime,
    zeitfenster: windowLabelFor(row.local_date, localTime),
    childrenCount: row.children_count,
    toddlerCount: row.toddler_count,
    adultCount: row.adult_count,
    packageCode: packageCodeOf(row.package_name_snapshot),
    packageName: row.package_name_snapshot,
    adultFlatRate: row.adult_flat_rate,
    honoreeFirstName: row.honoree_first_name ?? "",
    organizerName: row.organizer_name,
    editable: row.status === "confirmed" && guestEditOpen(row.local_date, row.timezone),
    cutoffLabel: cutoff.toFormat("dd.MM.yyyy, HH:mm"),
  };
}

export async function readGuestEdit(token: string): Promise<GuestEditView> {
  const link = await lookupEditToken(token);
  return withTenant(link.tenant_id, (tx) => viewFor(tx, link.reservation_id));
}

export async function readGuestEditWindows(args: {
  token: string;
  datum: string;
  kinder: number;
  kleinkinder: number;
  erwachsene: number;
  paket: "comfort" | "deluxe";
  planFloor: PlanFloor;
}): Promise<{ datum: string; times: string[] }> {
  const link = await lookupEditToken(args.token);
  return withTenant(link.tenant_id, async (tx) => {
    const current = await viewFor(tx, link.reservation_id);
    if (!current.editable) return { datum: args.datum, times: [] };
    const pkg = await rows<{ id: string }>(
      tx,
      sql`
        select id from packages
        where location_id = ${link.location_id} and status = 'active' and public_code = ${args.paket}
      `,
    );
    const labels = birthdaySlotLabels(args.datum);
    if (!pkg[0]) return { datum: args.datum, times: labels };
    const times: string[] = [];
    for (const zeitfenster of labels) {
      const loaded = await loadBookingContext(tx, link.location_id, pkg[0].id, args.datum, {
        excludeReservationId: link.reservation_id,
      });
      if (loaded.closed) continue;
      const start = parseVenueLocal(args.datum, windowStart(zeitfenster), loaded.rule.timezone);
      const end = start.plus({ minutes: windowMinutes(zeitfenster) });
      const occupancyStart = start.minus({ minutes: loaded.rule.bufferBefore });
      const occupancyEnd = end.plus({ minutes: loaded.rule.bufferAfter });
      const seated = await prepareSeating({
        tx,
        locationId: link.location_id,
        serviceDate: args.datum,
        timeZone: loaded.rule.timezone,
        now: new Date(),
        plan: args.planFloor,
        omitId: link.reservation_id,
        focus: {
          id: link.reservation_id,
          children: args.kinder + args.kleinkinder + args.erwachsene,
          start: occupancyStart.toUTC().toISO() ?? occupancyStart.toJSDate().toISOString(),
          end: occupancyEnd.toUTC().toISO() ?? occupancyEnd.toJSDate().toISOString(),
          modules: [],
          revise: false,
        },
        anchorStart: occupancyStart.toJSDate(),
        anchorEnd: occupancyEnd.toJSDate(),
      });
      if (seated.ok) times.push(zeitfenster);
    }
    return { datum: args.datum, times };
  });
}

export async function saveGuestEdit(args: {
  token: string;
  expectedVersion: number;
  localDate: string;
  zeitfenster: string;
  childrenCount: number;
  toddlerCount: number;
  adultCount: number;
  paket: "comfort" | "deluxe";
  adultFlatRate: boolean;
  planFloor: PlanFloor;
  correlationId: string;
}): Promise<GuestEditView> {
  const link = await lookupEditToken(args.token);
  try {
    return await withTenant(link.tenant_id, async (tx) => {
      const current = await rows<{
        id: string;
        status: string;
        version: number;
        reference: string;
        local_date: string;
        timezone: string;
      }>(
        tx,
        sql`
          select r.id, r.status, r.version, r.reference, r.local_date::text as local_date, l.timezone
          from reservations r
          join locations l on l.id = r.location_id
          where r.id = ${link.reservation_id}
          for update of r
        `,
      );
      const row = current[0];
      if (!row) throw new AppError("not_found", "reservation");
      if (row.status !== "confirmed") throw new AppError("conflict", "invalid_transition");
      if (!guestEditOpen(row.local_date, row.timezone) || !guestEditOpen(args.localDate, row.timezone)) {
        throw new AppError("conflict", "guest_cutoff");
      }
      if (row.version !== args.expectedVersion) throw new AppError("stale", "stale_version");
      if (!birthdaySlotLabels(args.localDate).includes(args.zeitfenster)) {
        throw new AppError("validation", "zeitfenster");
      }
      const pkg = await rows<{ id: string; name: string; price_minor: number; currency: string; duration_minutes: number }>(
        tx,
        sql`
          select id, name, price_minor, currency, duration_minutes
          from packages
          where location_id = ${link.location_id} and status = 'active' and public_code = ${args.paket}
        `,
      );
      if (!pkg[0]) throw new AppError("validation", "paket");
      const loaded = await loadBookingContext(tx, link.location_id, pkg[0].id, args.localDate, {
        excludeReservationId: row.id,
      });
      if (args.childrenCount < loaded.pkg.minChildren || args.childrenCount > loaded.pkg.maxChildren) {
        throw new AppError("validation", "party_size");
      }
      const localTime = windowStart(args.zeitfenster);
      const start = parseVenueLocal(args.localDate, localTime, loaded.rule.timezone);
      const end = start.plus({ minutes: windowMinutes(args.zeitfenster) });
      if (end.toISODate() !== start.toISODate()) throw new AppError("validation", "cross_midnight");
      if (row.local_date !== args.localDate) {
        const previous = await prepareSeating({
          tx,
          locationId: link.location_id,
          serviceDate: row.local_date,
          timeZone: loaded.rule.timezone,
          now: new Date(),
          plan: args.planFloor,
          omitId: row.id,
          anchorStart: start.toJSDate(),
          anchorEnd: end.toJSDate(),
        });
        if (!previous.ok) throw new AppError("conflict", "unavailable");
        await applySeating({
          tx,
          tenantId: link.tenant_id,
          locationId: link.location_id,
          prepared: previous.prepared,
          occupancy: previous.prepared.occupancy,
        });
      }
      const occupancyStart = start.minus({ minutes: loaded.rule.bufferBefore });
      const occupancyEnd = end.plus({ minutes: loaded.rule.bufferAfter });
      const seated = await prepareSeating({
        tx,
        locationId: link.location_id,
        serviceDate: args.localDate,
        timeZone: loaded.rule.timezone,
        now: new Date(),
        plan: args.planFloor,
        omitId: row.id,
        focus: {
          id: row.id,
          children: args.childrenCount + args.toddlerCount + args.adultCount,
          start: occupancyStart.toUTC().toISO() ?? occupancyStart.toJSDate().toISOString(),
          end: occupancyEnd.toUTC().toISO() ?? occupancyEnd.toJSDate().toISOString(),
          modules: [],
          revise: false,
        },
        anchorStart: occupancyStart.toJSDate(),
        anchorEnd: occupancyEnd.toJSDate(),
      });
      if (!seated.ok) throw new AppError("conflict", "unavailable");
      const flatUnit = args.adultFlatRate ? adultFlatRateMinor : 0;
      const updated = await rows<{ version: number }>(
        tx,
        sql`
          update reservations
          set starts_at = ${start.toJSDate().toISOString()}::timestamptz,
              ends_at = ${end.toJSDate().toISOString()}::timestamptz,
              local_date = ${args.localDate}::date,
              children_count = ${args.childrenCount},
              toddler_count = ${args.toddlerCount},
              adult_count = ${args.adultCount},
              package_id = ${pkg[0].id},
              package_name_snapshot = ${pkg[0].name},
              price_minor_snapshot = ${pkg[0].price_minor},
              currency_snapshot = ${pkg[0].currency},
              adult_flat_rate = ${args.adultFlatRate},
              adult_flat_unit_minor = ${flatUnit},
              adult_flat_total_minor = ${flatUnit * args.adultCount},
              combination_id = null,
              version = version + 1,
              updated_at = now()
          where id = ${row.id} and version = ${args.expectedVersion}
          returning version
        `,
      );
      const next = updated[0];
      if (!next) throw new AppError("stale", "stale_version");
      await applySeating({
        tx,
        tenantId: link.tenant_id,
        locationId: link.location_id,
        prepared: seated.prepared,
        occupancy: seated.prepared.occupancy,
      });
      await replaceReminder(tx, {
        tenantId: link.tenant_id,
        locationId: link.location_id,
        reservationId: row.id,
        reference: row.reference,
        version: next.version,
        localDate: args.localDate,
        timezone: loaded.rule.timezone,
      });
      await enqueueRescheduled(tx, {
        tenantId: link.tenant_id,
        locationId: link.location_id,
        reservationId: row.id,
        reference: row.reference,
        version: next.version,
        localDate: args.localDate,
        timezone: loaded.rule.timezone,
      });
      await insertAudit(tx, {
        tenantId: link.tenant_id,
        locationId: link.location_id,
        action: "reservations.booking.guest_edit",
        targetType: "reservation",
        targetId: row.id,
        outcome: "success",
        correlationId: args.correlationId,
        changes: {
          localDate: args.localDate,
          zeitfenster: args.zeitfenster,
          childrenCount: args.childrenCount,
          toddlerCount: args.toddlerCount,
          adultCount: args.adultCount,
          paket: args.paket,
        },
      });
      return viewFor(tx, row.id);
    });
  } catch (error) {
    if (pgCode(error) === "23P01") throw new AppError("conflict", "unavailable");
    throw error;
  }
}
