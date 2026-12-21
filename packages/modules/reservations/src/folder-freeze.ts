import { AppError } from "@masulino/contracts";
import { requirePermission, type ActorContext } from "@masulino/core";
import { rows, withTenant } from "@masulino/database";
import { sql } from "drizzle-orm";
import { DateTime } from "luxon";
import { dailyView, type DailyRow } from "./booking";
import { resolveIntakeLocation } from "./website-requests";

export type FolderFreeze = {
  generatedAt: string;
  stale: boolean;
  bookings: DailyRow[];
};

function versionsOf(rows: DailyRow[]): string {
  return rows.map((row) => `${row.id}:${row.version}`).sort().join("|");
}

export async function readFolderFreeze(args: {
  actor: ActorContext;
  locationId: string;
  localDate: string;
}): Promise<FolderFreeze | null> {
  requirePermission(args.actor, "reservations.booking.read", args.locationId);
  const current = await dailyView(args);
  return withTenant(args.actor.tenantId, async (tx) => {
    const found = await rows<{ generated_at: Date; snapshot: unknown }>(
      tx,
      sql`
        select generated_at, snapshot
        from preparation_sheets
        where location_id = ${args.locationId} and local_date = ${args.localDate}::date
      `,
    );
    const row = found[0];
    if (!row?.snapshot) return null;
    const bookings = parseBookings(row.snapshot);
    return {
      generatedAt: DateTime.fromJSDate(new Date(row.generated_at)).setZone("Europe/Berlin").toFormat("dd.MM.yyyy, HH:mm"),
      stale: versionsOf(bookings) !== versionsOf(current),
      bookings,
    };
  });
}

export async function writeFolderFreeze(args: {
  actor: ActorContext;
  locationId: string;
  localDate: string;
}): Promise<FolderFreeze> {
  requirePermission(args.actor, "reservations.booking.read", args.locationId);
  const bookings = await dailyView(args);
  return storeFreeze(args.actor.tenantId, args.locationId, args.localDate, bookings);
}

export async function freezeTomorrowFolder(now = new Date()): Promise<{ wrote: boolean; localDate: string | null }> {
  const berlin = DateTime.fromJSDate(now).setZone("Europe/Berlin");
  if (berlin.hour !== 15) return { wrote: false, localDate: null };
  const location = await resolveIntakeLocation();
  if (!location) return { wrote: false, localDate: null };
  const localDate = berlin.plus({ days: 1 }).toISODate();
  if (!localDate) return { wrote: false, localDate: null };
  const bookings = await withTenant(location.tenantId, async (tx) => {
    const reservations = await rows<{
      id: string;
      reference: string;
      status: string;
      starts_at: Date;
      organizer_name: string;
      organizer_phone: string;
      children_count: number;
      toddler_count: number;
      adult_count: number;
      honoree_first_name: string | null;
      adult_flat_rate: boolean;
      package_name_snapshot: string;
      price_minor_snapshot: number;
      currency_snapshot: string;
      version: number;
      timezone: string;
    }>(
      tx,
      sql`
        select r.id, r.reference, r.status, r.starts_at, r.organizer_name, r.organizer_phone,
               r.children_count, r.toddler_count, r.adult_count, r.honoree_first_name, r.adult_flat_rate,
               r.package_name_snapshot, r.price_minor_snapshot, r.currency_snapshot, r.version, l.timezone
        from reservations r
        join locations l on l.id = r.location_id
        where r.location_id = ${location.locationId} and r.local_date = ${localDate}::date
        order by r.starts_at
      `,
    );
    const mapped: DailyRow[] = [];
    for (const row of reservations) {
      const tables = await rows<{ name: string }>(
        tx,
        sql`
          select res.name
          from allocations a
          join resources res on res.id = a.resource_id
          where a.reservation_id = ${row.id}
          order by res.name
        `,
      );
      mapped.push({
        id: row.id,
        reference: row.reference,
        status: row.status,
        localTime: DateTime.fromJSDate(new Date(row.starts_at)).setZone(row.timezone).toFormat("HH:mm"),
        organizerName: row.organizer_name,
        organizerPhone: row.organizer_phone,
        childrenCount: row.children_count,
        toddlerCount: row.toddler_count,
        adultCount: row.adult_count,
        honoreeFirstName: row.honoree_first_name ?? "",
        adultFlatRate: row.adult_flat_rate,
        packageName: row.package_name_snapshot,
        priceMinor: row.price_minor_snapshot,
        currency: row.currency_snapshot.trim(),
        tables: tables.map((table) => table.name),
        tasks: [],
        version: row.version,
      });
    }
    return mapped;
  });
  await storeFreeze(location.tenantId, location.locationId, localDate, bookings);
  return { wrote: true, localDate };
}

async function storeFreeze(
  tenantId: string,
  locationId: string,
  localDate: string,
  bookings: DailyRow[],
): Promise<FolderFreeze> {
  return withTenant(tenantId, async (tx) => {
    const saved = await rows<{ generated_at: Date }>(
      tx,
      sql`
        insert into preparation_sheets (tenant_id, location_id, local_date, lines, snapshot)
        values (
          ${tenantId}, ${locationId}, ${localDate}::date,
          ${JSON.stringify([])}::jsonb, ${JSON.stringify(bookings)}::jsonb
        )
        on conflict (tenant_id, location_id, local_date)
        do update set snapshot = excluded.snapshot, generated_at = now()
        returning generated_at
      `,
    );
    const generated = saved[0];
    if (!generated) throw new AppError("conflict", "sheet");
    return {
      generatedAt: DateTime.fromJSDate(new Date(generated.generated_at)).setZone("Europe/Berlin").toFormat("dd.MM.yyyy, HH:mm"),
      stale: false,
      bookings,
    };
  });
}

function parseBookings(value: unknown): DailyRow[] {
  const raw = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  return Array.isArray(raw) ? (raw as DailyRow[]) : [];
}
