import type { PlanFloor, SeatCorner, SeatModule, SeatParty, SeatPlan, SeatPlanInput } from "@masulino/contracts";
import { rows, type Tx } from "@masulino/database";
import { sql } from "drizzle-orm";

export type { PlanFloor, SeatCorner, SeatModule, SeatParty, SeatPlan, SeatPlanInput };

export type PreparedSeat = {
  plan: SeatPlan;
  affected: string[];
  resourceIds: Map<string, string[]>;
  occupancy: Map<string, { start: string; end: string }>;
};

const tableName = /^Tisch (\d+)(?:\.\d+)?$/;

export function groupTableNames(names: readonly string[]): string[] {
  const labels: string[] = [];
  for (const name of names) {
    const label = name.replace(/\.\d+$/, "");
    if (!labels.includes(label)) labels.push(label);
  }
  return labels;
}

export function seatLabel(modules: readonly SeatModule[]): string {
  const labels: string[] = [];
  for (const module of modules) {
    const label = `Tisch ${module.table}`;
    if (!labels.includes(label)) labels.push(label);
  }
  return labels.join(", ");
}

function parseModule(name: string): SeatModule | null {
  const match = tableName.exec(name);
  if (!match) return null;
  const table = Number(match[1]);
  if (table < 1 || table > 14) return null;
  return { table, module: 1 };
}

function moduleResourceName(module: SeatModule): string {
  return `Tisch ${module.table}`;
}

function overlaps(leftStart: number, leftEnd: number, rightStart: number, rightEnd: number): boolean {
  return leftStart < rightEnd && rightStart < leftEnd;
}

type StoredParty = SeatParty & { startMs: number; endMs: number };

async function loadSeated(tx: Tx, locationId: string, serviceDate: string): Promise<StoredParty[]> {
  const found = await rows<{
    id: string;
    children_count: number;
    toddler_count: number;
    adult_count: number;
    starts_at: Date;
    ends_at: Date;
    occ_start: Date | null;
    occ_end: Date | null;
    name: string | null;
    request_id: string | null;
  }>(
    tx,
    sql`
      select r.id, r.children_count, r.toddler_count, r.adult_count, r.starts_at, r.ends_at,
             lower(a.occupancy) as occ_start, upper(a.occupancy) as occ_end,
             res.name, wr.id::text as request_id
      from reservations r
      left join allocations a on a.reservation_id = r.id
      left join resources res on res.id = a.resource_id
      left join website_booking_requests wr on wr.reservation_id = r.id
      where r.location_id = ${locationId}
        and r.local_date = ${serviceDate}::date
        and r.status = 'confirmed'
    `,
  );
  const byId = new Map<string, StoredParty>();
  for (const row of found) {
    const start = new Date(row.occ_start ?? row.starts_at);
    const end = new Date(row.occ_end ?? row.ends_at);
    const current = byId.get(row.id) ?? {
      id: row.id,
      children: row.children_count + row.toddler_count + row.adult_count,
      start: start.toISOString(),
      end: end.toISOString(),
      startMs: start.getTime(),
      endMs: end.getTime(),
      modules: [],
      revise: false,
      seatKey: row.request_id ?? row.id,
    };
    if (row.occ_start && row.occ_end) {
      const occStart = new Date(row.occ_start);
      const occEnd = new Date(row.occ_end);
      current.start = occStart.toISOString();
      current.end = occEnd.toISOString();
      current.startMs = occStart.getTime();
      current.endMs = occEnd.getTime();
    }
    const module = row.name ? parseModule(row.name) : null;
    if (module && !current.modules.some((item) => item.table === module.table && item.module === module.module)) {
      current.modules.push(module);
    }
    byId.set(row.id, current);
  }
  return [...byId.values()];
}

function affectedIds(parties: StoredParty[], anchorStart: number, anchorEnd: number): string[] {
  const pending = parties.filter((party) => overlaps(party.startMs, party.endMs, anchorStart, anchorEnd));
  const ids = new Set(pending.map((party) => party.id));
  let grew = true;
  while (grew) {
    grew = false;
    for (const party of parties) {
      if (ids.has(party.id)) continue;
      const touches = parties.some(
        (other) => ids.has(other.id) && overlaps(party.startMs, party.endMs, other.startMs, other.endMs),
      );
      if (!touches) continue;
      ids.add(party.id);
      grew = true;
    }
  }
  return [...ids];
}

export async function prepareSeating(args: {
  tx: Tx;
  locationId: string;
  serviceDate: string;
  timeZone: string;
  now: Date;
  plan: PlanFloor;
  focus?: SeatParty;
  omitId?: string;
  /** Parties already planned in memory. They occupy tables without being stored. */
  held?: SeatParty[];
  anchorStart: Date;
  anchorEnd: Date;
}): Promise<{ ok: true; prepared: PreparedSeat } | { ok: false; suggestions: SeatCorner[] }> {
  const stored = await loadSeated(args.tx, args.locationId, args.serviceDate);
  const parties = stored.filter((party) => party.id !== args.omitId && party.id !== args.focus?.id);
  const seen = new Set(parties.map((party) => party.id));
  for (const party of args.held ?? []) {
    if (party.id === args.omitId || party.id === args.focus?.id || seen.has(party.id)) continue;
    seen.add(party.id);
    parties.push({
      ...party,
      startMs: new Date(party.start).getTime(),
      endMs: new Date(party.end).getTime(),
    });
  }
  if (args.focus) {
    parties.push({
      ...args.focus,
      startMs: new Date(args.focus.start).getTime(),
      endMs: new Date(args.focus.end).getTime(),
    });
  }
  const planned = args.plan({
    serviceDate: args.serviceDate,
    timeZone: args.timeZone,
    now: args.now.toISOString(),
    parties,
  });
  if (args.focus && planned.unplaced.includes(args.focus.id)) {
    return { ok: false, suggestions: planned.suggestions };
  }
  const affected = new Set(affectedIds(parties, args.anchorStart.getTime(), args.anchorEnd.getTime()));
  if (args.omitId) affected.add(args.omitId);
  const resources = await rows<{ id: string; name: string }>(
    args.tx,
    sql`
      select id, name from resources
      where location_id = ${args.locationId} and status = 'active'
    `,
  );
  const byName = new Map(resources.map((row) => [row.name, row.id]));
  const resourceIds = new Map<string, string[]>();
  const occupancy = new Map<string, { start: string; end: string }>();
  for (const assignment of planned.assignments) {
    if (!affected.has(assignment.id)) continue;
    const party = parties.find((item) => item.id === assignment.id);
    if (!party) continue;
    occupancy.set(assignment.id, { start: party.start, end: party.end });
    const ids: string[] = [];
    for (const module of assignment.modules) {
      const resourceId = byName.get(moduleResourceName(module));
      if (!resourceId) return { ok: false, suggestions: planned.suggestions };
      ids.push(resourceId);
    }
    resourceIds.set(assignment.id, ids);
  }
  return {
    ok: true,
    prepared: { plan: planned, affected: [...affected], resourceIds, occupancy },
  };
}

export async function applySeating(args: {
  tx: Tx;
  tenantId: string;
  locationId: string;
  prepared: PreparedSeat;
  occupancy: Map<string, { start: string; end: string }>;
}): Promise<void> {
  for (const id of args.prepared.affected) {
    await args.tx.execute(sql`delete from allocations where reservation_id = ${id}`);
  }
  for (const [id, resourceIds] of args.prepared.resourceIds) {
    const window = args.occupancy.get(id);
    if (!window) continue;
    for (const resourceId of resourceIds) {
      await args.tx.execute(sql`
        insert into allocations (tenant_id, location_id, reservation_id, resource_id, occupancy)
        values (
          ${args.tenantId}, ${args.locationId}, ${id}, ${resourceId},
          tstzrange(${window.start}::timestamptz, ${window.end}::timestamptz, '[)')
        )
      `);
    }
  }
}
