import { randomUUID } from "node:crypto";
import { AppError, isCalendarDate } from "@masulino/contracts";
import { requirePermission, type ActorContext } from "@masulino/core";
import { rows, withPublic, withTenant } from "@masulino/database";
import { sql } from "drizzle-orm";
import { DateTime } from "luxon";
import { assertModuleEnabled, bumpRate, formatMinute, loadBookingContext, openingFor } from "./context";
import { prepareSeating, seatLabel, type PlanFloor } from "./floor-seat";
import { parseVenueLocal } from "./time";

export type PublishedVenue = {
  tenantId: string;
  locationId: string;
  locationName: string;
  timezone: string;
  tenantName: string;
  publicSlug: string;
};

export async function resolvePublishedVenue(slug: string): Promise<PublishedVenue | null> {
  const found = await withPublic((tx) =>
    rows<{
      tenant_id: string;
      location_id: string;
      location_name: string;
      timezone: string;
      tenant_name: string;
      public_slug: string;
    }>(tx, sql`select * from app.lookup_published_venue(${slug})`),
  );
  const row = found[0];
  if (!row) return null;
  return {
    tenantId: row.tenant_id,
    locationId: row.location_id,
    locationName: row.location_name,
    timezone: row.timezone,
    tenantName: row.tenant_name,
    publicSlug: row.public_slug,
  };
}

export async function publicPackages(slug: string): Promise<{ id: string; name: string; priceMinor: number; currency: string }[]> {
  const venue = await resolvePublishedVenue(slug);
  if (!venue) throw new AppError("not_found", "venue");
  return withTenant(venue.tenantId, async (tx) => {
    await assertModuleEnabled(tx, "reservations");
    const packages = await rows<{ id: string; name: string; price_minor: number; currency: string }>(
      tx,
      sql`
        select id, name, price_minor, currency
        from packages
        where location_id = ${venue.locationId} and status = 'active'
        order by name
      `,
    );
    return packages.map((row) => ({
      id: row.id,
      name: row.name,
      priceMinor: row.price_minor,
      currency: row.currency.trim(),
    }));
  });
}

export type AvailabilitySlot = {
  localTime: string;
  available: boolean;
};

export async function publicAvailability(args: {
  slug: string;
  localDate: string;
  childrenCount: number;
  toddlerCount?: number;
  adultCount: number;
  packageId: string;
  planFloor: PlanFloor;
}): Promise<{ closed: boolean; slots: AvailabilitySlot[] }> {
  const venue = await resolvePublishedVenue(args.slug);
  if (!venue) throw new AppError("not_found", "venue");
  return withTenant(venue.tenantId, async (tx) => {
    await assertModuleEnabled(tx, "reservations");
    await bumpRate(tx, venue.tenantId, `availability:${venue.locationId}`, 300);
    const loaded = await loadBookingContext(tx, venue.locationId, args.packageId, args.localDate);
    const opening = openingFor(loaded, args.localDate);
    if (!opening || loaded.closed) return { closed: true, slots: [] };
    const duration = loaded.pkg.durationMinutes;
    const slots: AvailabilitySlot[] = [];
    const previewId = randomUUID();
    let checked = 0;
    for (let minute = opening.startMinute; minute + duration <= opening.endMinute; minute += loaded.rule.slotMinutes) {
      checked += 1;
      if (checked > 24) break;
      const localTime = formatMinute(minute);
      const start = parseVenueLocal(args.localDate, localTime, loaded.rule.timezone);
      const end = start.plus({ minutes: duration });
      const occupancyStart = start.minus({ minutes: loaded.rule.bufferBefore });
      const occupancyEnd = end.plus({ minutes: loaded.rule.bufferAfter });
      const prepared = await prepareSeating({
        tx,
        locationId: venue.locationId,
        serviceDate: args.localDate,
        timeZone: loaded.rule.timezone,
        now: new Date(),
        plan: args.planFloor,
        focus: {
          id: previewId,
          children: args.childrenCount + (args.toddlerCount ?? 0) + args.adultCount,
          start: occupancyStart.toUTC().toISO() ?? occupancyStart.toJSDate().toISOString(),
          end: occupancyEnd.toUTC().toISO() ?? occupancyEnd.toJSDate().toISOString(),
          modules: [],
          revise: false,
        },
        anchorStart: occupancyStart.toJSDate(),
        anchorEnd: occupancyEnd.toJSDate(),
      });
      slots.push({ localTime, available: prepared.ok });
    }
    return { closed: false, slots };
  });
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type StaffSlot = {
  localTime: string;
  table: string;
};

function venueToday(timezone: string): string {
  const today = DateTime.now().setZone(timezone).toISODate();
  if (!today) throw new AppError("validation", "date");
  return today;
}

function plusDays(iso: string, days: number, timezone: string): string {
  const next = DateTime.fromISO(iso, { zone: timezone }).plus({ days }).toISODate();
  if (!next) throw new AppError("validation", "date");
  return next;
}

/** Free start times for a staff booking. Each slot names the table the seating plan would use. */
export async function staffSlotAvailability(args: {
  actor: ActorContext;
  locationId: string;
  localDate: string;
  childrenCount: number;
  toddlerCount?: number;
  adultCount: number;
  packageId: string;
  planFloor: PlanFloor;
}): Promise<{ closed: boolean; slots: StaffSlot[] }> {
  requirePermission(args.actor, "reservations.booking.create", args.locationId);
  if (!isCalendarDate(args.localDate)) throw new AppError("validation", "date");
  if (!UUID.test(args.packageId)) throw new AppError("validation", "package");
  if (!Number.isInteger(args.childrenCount) || args.childrenCount < 1 || args.childrenCount > 40) {
    throw new AppError("validation", "party_size");
  }
  if (!Number.isInteger(args.adultCount) || args.adultCount < 0 || args.adultCount > 40) {
    throw new AppError("validation", "party_size");
  }

  return withTenant(args.actor.tenantId, async (tx) => {
    const loaded = await loadBookingContext(tx, args.locationId, args.packageId, args.localDate);
    const today = venueToday(loaded.rule.timezone);
    if (args.localDate < today) throw new AppError("validation", "date");
    if (args.localDate > plusDays(today, loaded.rule.horizonDays, loaded.rule.timezone)) {
      throw new AppError("validation", "horizon");
    }
    if (args.childrenCount < loaded.pkg.minChildren || args.childrenCount > loaded.pkg.maxChildren) {
      throw new AppError("validation", "party_size");
    }
    const opening = openingFor(loaded, args.localDate);
    if (!opening || loaded.closed) return { closed: true, slots: [] };

    const duration = loaded.pkg.durationMinutes;
    const slots: StaffSlot[] = [];
    const previewId = randomUUID();
    let checked = 0;
    for (let minute = opening.startMinute; minute + duration <= opening.endMinute; minute += loaded.rule.slotMinutes) {
      checked += 1;
      if (checked > 24) break;
      const localTime = formatMinute(minute);
      const start = parseVenueLocal(args.localDate, localTime, loaded.rule.timezone);
      const end = start.plus({ minutes: duration });
      const occupancyStart = start.minus({ minutes: loaded.rule.bufferBefore });
      const occupancyEnd = end.plus({ minutes: loaded.rule.bufferAfter });
      const prepared = await prepareSeating({
        tx,
        locationId: args.locationId,
        serviceDate: args.localDate,
        timeZone: loaded.rule.timezone,
        now: new Date(),
        plan: args.planFloor,
        focus: {
          id: previewId,
          children: args.childrenCount + (args.toddlerCount ?? 0) + args.adultCount,
          start: occupancyStart.toUTC().toISO() ?? occupancyStart.toJSDate().toISOString(),
          end: occupancyEnd.toUTC().toISO() ?? occupancyEnd.toJSDate().toISOString(),
          modules: [],
          revise: false,
        },
        anchorStart: occupancyStart.toJSDate(),
        anchorEnd: occupancyEnd.toJSDate(),
      });
      if (!prepared.ok) continue;
      const modules = prepared.prepared.plan.assignments.find((row) => row.id === previewId)?.modules ?? [];
      const table = seatLabel(modules);
      if (!table) continue;
      slots.push({ localTime, table });
    }
    return { closed: false, slots };
  });
}

export async function birthdayPackage(
  slug: string,
  code: string,
): Promise<{ tenantId: string; locationId: string; packageId: string }> {
  const venue = await resolvePublishedVenue(slug);
  if (!venue) throw new AppError("not_found", "venue");
  const found = await withTenant(venue.tenantId, async (tx) => {
    await assertModuleEnabled(tx, "reservations");
    return rows<{ id: string }>(
      tx,
      sql`
        select id from packages
        where location_id = ${venue.locationId}
          and status = 'active'
          and public_code = ${code}
      `,
    );
  });
  const pkg = found[0];
  if (!pkg) throw new AppError("not_found", "package", { package: code });
  return { tenantId: venue.tenantId, locationId: venue.locationId, packageId: pkg.id };
}

/** Times that can be booked for every requested package. Both packages share a duration today. */
export async function birthdayTimes(args: {
  slug: string;
  localDate: string;
  childrenCount: number;
  toddlerCount?: number;
  adultCount: number;
  packageCodes: readonly string[];
  planFloor: PlanFloor;
}): Promise<{ closed: boolean; times: string[] }> {
  const venue = await resolvePublishedVenue(args.slug);
  if (!venue) throw new AppError("not_found", "venue");
  const packages = await withTenant(venue.tenantId, async (tx) => {
    await assertModuleEnabled(tx, "reservations");
    return rows<{ id: string; public_code: string }>(
      tx,
      sql`
        select id, public_code
        from packages
        where location_id = ${venue.locationId}
          and status = 'active'
          and public_code in (${sql.join(
            args.packageCodes.map((code) => sql`${code}`),
            sql`, `,
          )})
      `,
    );
  });
  for (const code of args.packageCodes) {
    if (!packages.some((row) => row.public_code === code)) {
      throw new AppError("not_found", "package", { package: code });
    }
  }
  const lists: string[][] = [];
  for (const code of args.packageCodes) {
    const pkg = packages.find((row) => row.public_code === code);
    if (!pkg) throw new AppError("not_found", "package", { package: code });
    const result = await publicAvailability({
      slug: args.slug,
      localDate: args.localDate,
      childrenCount: args.childrenCount,
      toddlerCount: args.toddlerCount,
      adultCount: args.adultCount,
      packageId: pkg.id,
      planFloor: args.planFloor,
    });
    if (result.closed) return { closed: true, times: [] };
    lists.push(result.slots.filter((slot) => slot.available).map((slot) => slot.localTime));
  }
  const [first, ...rest] = lists;
  const times = (first ?? []).filter((time) => rest.every((list) => list.includes(time)));
  return { closed: false, times };
}
