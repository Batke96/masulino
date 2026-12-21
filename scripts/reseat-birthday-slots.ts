import pg from "pg";
import { planSeating } from "@masulino/indoor-play";

type DayRow = {
  tenant_id: string;
  location_id: string;
  local_date: string;
  timezone: string;
};

type PartyRow = {
  reservation_id: string;
  children_count: number;
  toddler_count: number;
  adult_count: number;
  occ_start: Date;
  occ_end: Date;
};

/**
 * After weekend windows move, overlapping table holds are planned again.
 * Occupancy keeps the published buffers around the new visit.
 */
export async function reseatMismatchedBirthdaySlots(connectionString: string): Promise<void> {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const days = await client.query<DayRow>(
      `
      select distinct r.tenant_id, r.location_id, r.local_date::text as local_date, l.timezone
      from reservations r
      join locations l on l.id = r.location_id
      left join venue_rules vr on vr.location_id = r.location_id and vr.status = 'published'
      left join allocations a on a.reservation_id = r.id
      where r.local_date >= (now() at time zone 'Europe/Berlin')::date
        and r.status = 'confirmed'
        and (
          a.id is null
          or a.occupancy <> tstzrange(
            r.starts_at - make_interval(mins => coalesce(vr.buffer_before_minutes, 0)),
            r.ends_at + make_interval(mins => coalesce(vr.buffer_after_minutes, 0)),
            '[)'
          )
        )
      `,
    );
    for (const day of days.rows) {
      await reseatDay(client, day);
    }
  } finally {
    await client.end();
  }
}

async function reseatDay(client: pg.Client, day: DayRow): Promise<void> {
  const parties = await client.query<PartyRow>(
    `
    select r.id as reservation_id, r.children_count, r.toddler_count, r.adult_count,
           (r.starts_at - make_interval(mins => coalesce(vr.buffer_before_minutes, 0))) as occ_start,
           (r.ends_at + make_interval(mins => coalesce(vr.buffer_after_minutes, 0))) as occ_end
    from reservations r
    left join venue_rules vr on vr.location_id = r.location_id and vr.status = 'published'
    where r.location_id = $1 and r.local_date = $2::date and r.status = 'confirmed'
    `,
    [day.location_id, day.local_date],
  );
  if (parties.rows.length === 0) return;
  const plan = planSeating({
    serviceDate: day.local_date,
    timeZone: day.timezone,
    now: new Date().toISOString(),
    parties: parties.rows.map((row) => ({
      id: row.reservation_id,
      children: row.children_count + row.toddler_count + row.adult_count,
      start: new Date(row.occ_start).toISOString(),
      end: new Date(row.occ_end).toISOString(),
      modules: [],
      revise: false,
    })),
  });
  if (plan.unplaced.length > 0) {
    throw new Error(`Could not reseat ${plan.unplaced.length} parties on ${day.local_date}.`);
  }
  const resources = await client.query<{ id: string; name: string }>(
    `select id, name from resources where location_id = $1 and status = 'active'`,
    [day.location_id],
  );
  const resourceIds = new Map(resources.rows.map((row) => [row.name, row.id]));
  await client.query("begin");
  try {
    await client.query(
      `delete from allocations where reservation_id = any($1::uuid[])`,
      [parties.rows.map((row) => row.reservation_id)],
    );
    for (const assignment of plan.assignments) {
      const row = parties.rows.find((item) => item.reservation_id === assignment.id);
      if (!row) continue;
      const tables = [...new Set(assignment.modules.map((module) => module.table))];
      for (const table of tables) {
        const resourceId = resourceIds.get(`Tisch ${table}`);
        if (!resourceId) throw new Error(`Missing Tisch ${table}`);
        await client.query(
          `insert into allocations (tenant_id, location_id, reservation_id, resource_id, occupancy)
           values ($1, $2, $3, $4, tstzrange($5::timestamptz, $6::timestamptz, '[)'))`,
          [
            day.tenant_id,
            day.location_id,
            row.reservation_id,
            resourceId,
            new Date(row.occ_start).toISOString(),
            new Date(row.occ_end).toISOString(),
          ],
        );
      }
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}
