import { AppError, type RescheduleBookingInput } from "@masulino/contracts";
import { insertAudit, requirePermission, type ActorContext } from "@masulino/core";
import { pgCode, rows, withTenant, type Tx } from "@masulino/database";
import { sql } from "drizzle-orm";
import { requireGuestSession } from "./access";
import { loadBookingContext } from "./context";
import { enqueueRescheduled, replaceReminder } from "./delivery";
import { applySeating, prepareSeating, type PlanFloor, type SeatModule } from "./floor-seat";
import { classifyGuestPatch } from "./guest-policy";
import { parseVenueLocal } from "./time";

const tableName = /^Tisch (\d+)(?:\.\d+)?$/;

function instant(value: { toUTC: () => { toISO: () => string | null }; toJSDate: () => Date }): string {
  return value.toUTC().toISO() ?? value.toJSDate().toISOString();
}

export async function rescheduleReservation(args: {
  actor: ActorContext;
  input: RescheduleBookingInput;
  correlationId: string;
  planFloor: PlanFloor;
}): Promise<{ id: string; version: number; localDate: string; localTime: string }> {
  try {
    return await withTenant(args.actor.tenantId, async (tx) => {
      const found = await rows<{
        id: string;
        location_id: string;
        status: string;
        version: number;
        reference: string;
        package_id: string;
        children_count: number;
        toddler_count: number;
        adult_count: number;
        local_date: string;
        starts_at: Date;
        ends_at: Date;
      }>(
        tx,
        sql`
          select id, location_id, status, version, reference, package_id, children_count, toddler_count, adult_count,
                 local_date::text as local_date, starts_at, ends_at
          from reservations
          where id = ${args.input.reservationId}
          for update
        `,
      );
      const current = found[0];
      if (!current) throw new AppError("not_found", "reservation");
      requirePermission(args.actor, "reservations.booking.update", current.location_id);
      if (current.status !== "confirmed") throw new AppError("conflict", "invalid_transition");
      if (current.version !== args.input.expectedVersion) throw new AppError("stale", "stale_version");
      const children = args.input.childrenCount ?? current.children_count;
      const toddlers = args.input.toddlerCount ?? current.toddler_count;
      const adults = args.input.adultCount ?? current.adult_count;
      const loaded = await loadBookingContext(tx, current.location_id, current.package_id, args.input.localDate, {
        excludeReservationId: current.id,
      });
      if (children < loaded.pkg.minChildren || children > loaded.pkg.maxChildren) {
        throw new AppError("validation", "party_size");
      }
      const start = parseVenueLocal(args.input.localDate, args.input.localTime, loaded.rule.timezone);
      const end = start.plus({ minutes: loaded.pkg.durationMinutes });
      if (end.toISODate() !== start.toISODate()) throw new AppError("validation", "cross_midnight");
      const held = await rows<{ name: string; occ_start: Date; occ_end: Date }>(
        tx,
        sql`
          select res.name, lower(a.occupancy) as occ_start, upper(a.occupancy) as occ_end
          from allocations a
          join resources res on res.id = a.resource_id
          where a.reservation_id = ${current.id}
        `,
      );
      const modules: SeatModule[] = [];
      for (const row of held) {
        const match = tableName.exec(row.name);
        if (!match) continue;
        const table = Number(match[1]);
        if (table < 1 || table > 14 || modules.some((item) => item.table === table)) continue;
        modules.push({ table, module: 1 });
      }
      const oldStart = held[0] ? new Date(held[0].occ_start) : new Date(current.starts_at);
      const oldEnd = held[0] ? new Date(held[0].occ_end) : new Date(current.ends_at);
      if (current.local_date !== args.input.localDate) {
        const previous = await prepareSeating({
          tx,
          locationId: current.location_id,
          serviceDate: current.local_date,
          timeZone: loaded.rule.timezone,
          now: new Date(),
          plan: args.planFloor,
          omitId: current.id,
          anchorStart: oldStart,
          anchorEnd: oldEnd,
        });
        if (!previous.ok) throw new AppError("conflict", "unavailable", { suggestions: previous.suggestions });
        await applySeating({
          tx,
          tenantId: args.actor.tenantId,
          locationId: current.location_id,
          prepared: previous.prepared,
          occupancy: previous.prepared.occupancy,
        });
      }
      const occupancyStart = start.minus({ minutes: loaded.rule.bufferBefore });
      const occupancyEnd = end.plus({ minutes: loaded.rule.bufferAfter });
      const sameDay = current.local_date === args.input.localDate;
      const seated = await prepareSeating({
        tx,
        locationId: current.location_id,
        serviceDate: args.input.localDate,
        timeZone: loaded.rule.timezone,
        now: new Date(),
        plan: args.planFloor,
        focus: {
          id: current.id,
          children: children + toddlers + adults,
          start: instant(occupancyStart),
          end: instant(occupancyEnd),
          modules,
          revise: modules.length > 0,
        },
        anchorStart: sameDay && oldStart < occupancyStart.toJSDate() ? oldStart : occupancyStart.toJSDate(),
        anchorEnd: sameDay && oldEnd > occupancyEnd.toJSDate() ? oldEnd : occupancyEnd.toJSDate(),
      });
      if (!seated.ok) throw new AppError("conflict", "unavailable", { suggestions: seated.suggestions });
      const updated = await rows<{ version: number }>(
        tx,
        sql`
          update reservations
          set starts_at = ${start.toJSDate().toISOString()}::timestamptz,
              ends_at = ${end.toJSDate().toISOString()}::timestamptz,
              local_date = ${args.input.localDate}::date,
              children_count = ${children},
              toddler_count = ${toddlers},
              adult_count = ${adults},
              combination_id = null,
              version = version + 1,
              updated_at = now()
          where id = ${current.id} and version = ${args.input.expectedVersion}
          returning version
        `,
      );
      const next = updated[0];
      if (!next) throw new AppError("stale", "stale_version");
      await applySeating({
        tx,
        tenantId: args.actor.tenantId,
        locationId: current.location_id,
        prepared: seated.prepared,
        occupancy: seated.prepared.occupancy,
      });
      await replaceReminder(tx, {
        tenantId: args.actor.tenantId,
        locationId: current.location_id,
        reservationId: current.id,
        reference: current.reference,
        version: next.version,
        localDate: args.input.localDate,
        timezone: loaded.rule.timezone,
      });
      await enqueueRescheduled(tx, {
        tenantId: args.actor.tenantId,
        locationId: current.location_id,
        reservationId: current.id,
        reference: current.reference,
        version: next.version,
        localDate: args.input.localDate,
        timezone: loaded.rule.timezone,
      });
      await insertAudit(tx, {
        tenantId: args.actor.tenantId,
        locationId: current.location_id,
        actorPrincipalId: args.actor.principalId,
        action: "reservations.booking.update",
        targetType: "reservation",
        targetId: current.id,
        outcome: "success",
        correlationId: args.correlationId,
        changes: { localDate: args.input.localDate, localTime: args.input.localTime, version: next.version },
      });
      return {
        id: current.id,
        version: next.version,
        localDate: args.input.localDate,
        localTime: args.input.localTime,
      };
    });
  } catch (error) {
    if (pgCode(error) === "23P01") throw new AppError("conflict", "unavailable");
    throw error;
  }
}

export async function applyGuestPatch(args: {
  sessionToken: string;
  patch: { expectedVersion: number; organizerPhone?: string; notes?: string };
  correlationId: string;
}): Promise<{ version: number }> {
  if (classifyGuestPatch(args.patch) !== "apply") {
    throw new AppError("validation", "staff_review");
  }
  const session = await requireGuestSession(args.sessionToken);
  return withTenant(session.tenant_id, async (tx) => {
    await assertReservationsOpen(tx);
    const phone = args.patch.organizerPhone ?? null;
    const notes = args.patch.notes === undefined ? null : args.patch.notes;
    const updated = await rows<{ version: number; location_id: string }>(
      tx,
      sql`
        update reservations
        set organizer_phone = coalesce(${phone}, organizer_phone),
            notes = case when ${notes}::text is null then notes else ${notes} end,
            version = version + 1,
            updated_at = now()
        where id = ${session.reservation_id}
          and version = ${args.patch.expectedVersion}
          and status in ('confirmed', 'requested')
        returning version, location_id
      `,
    );
    const next = updated[0];
    if (!next) throw new AppError("stale", "stale_version");
    await insertAudit(tx, {
      tenantId: session.tenant_id,
      locationId: next.location_id,
      action: "reservations.booking.update",
      targetType: "reservation",
      targetId: session.reservation_id,
      outcome: "success",
      correlationId: args.correlationId,
      changes: { organizerPhone: args.patch.organizerPhone, notes: args.patch.notes },
    });
    return { version: next.version };
  });
}

export async function updateReservationContact(args: {
  actor: ActorContext;
  reservationId: string;
  expectedVersion: number;
  organizerPhone: string;
  notes: string;
  correlationId: string;
}): Promise<{ version: number }> {
  return withTenant(args.actor.tenantId, async (tx) => {
    const found = await rows<{ id: string; location_id: string; version: number; status: string }>(
      tx,
      sql`
        select id, location_id, version, status
        from reservations
        where id = ${args.reservationId}
        for update
      `,
    );
    const current = found[0];
    if (!current) throw new AppError("not_found", "reservation");
    requirePermission(args.actor, "reservations.booking.update", current.location_id);
    if (current.status === "cancelled" || current.status === "completed" || current.status === "no_show") {
      throw new AppError("conflict", "invalid_transition");
    }
    if (current.version !== args.expectedVersion) throw new AppError("stale", "stale_version");
    const updated = await rows<{ version: number }>(
      tx,
      sql`
        update reservations
        set organizer_phone = ${args.organizerPhone},
            notes = ${args.notes},
            version = version + 1,
            updated_at = now()
        where id = ${current.id} and version = ${args.expectedVersion}
        returning version
      `,
    );
    const next = updated[0];
    if (!next) throw new AppError("stale", "stale_version");
    await insertAudit(tx, {
      tenantId: args.actor.tenantId,
      locationId: current.location_id,
      actorPrincipalId: args.actor.principalId,
      action: "reservations.booking.update",
      targetType: "reservation",
      targetId: current.id,
      outcome: "success",
      correlationId: args.correlationId,
      changes: { organizerPhone: args.organizerPhone, notes: args.notes, version: next.version },
    });
    return { version: next.version };
  });
}

export async function routeGuestToStaff(args: {
  sessionToken: string;
  expectedVersion: number;
  kind: "change" | "cancel";
  message: string;
  correlationId: string;
}): Promise<{ routedToStaff: true }> {
  const session = await requireGuestSession(args.sessionToken);
  return withTenant(session.tenant_id, async (tx) => {
    const found = await rows<{ id: string; location_id: string; version: number; status: string }>(
      tx,
      sql`
        select id, location_id, version, status
        from reservations
        where id = ${session.reservation_id}
      `,
    );
    const current = found[0];
    if (!current) throw new AppError("not_found", "reservation");
    if (current.version !== args.expectedVersion) throw new AppError("stale", "stale_version");
    if (current.status !== "confirmed" && current.status !== "requested") {
      throw new AppError("conflict", "invalid_transition");
    }
    const clean = args.message.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, 80);
    const title = args.kind === "cancel" ? "Gast bittet um Stornierung" : `Gast bittet um Änderung${clean ? `: ${clean}` : ""}`;
    await tx.execute(sql`
      insert into reservation_tasks (tenant_id, location_id, reservation_id, title, status)
      values (${session.tenant_id}, ${current.location_id}, ${current.id}, ${title}, 'open')
    `);
    await insertAudit(tx, {
      tenantId: session.tenant_id,
      locationId: current.location_id,
      action: "reservations.booking.staff_request",
      targetType: "reservation",
      targetId: current.id,
      outcome: "success",
      correlationId: args.correlationId,
      changes: { kind: args.kind },
    });
    return { routedToStaff: true as const };
  });
}

async function assertReservationsOpen(tx: Tx): Promise<void> {
  const found = await rows<{ enabled: boolean }>(
    tx,
    sql`select enabled from module_entitlements where module_id = 'reservations'`,
  );
  if (found[0]?.enabled !== true) throw new AppError("forbidden", "entitlement");
}
