import { randomUUID } from "node:crypto";
import pg from "pg";
import { floorModules, planSeating } from "@masulino/indoor-play";
import { loadProductionOperatorEnv, loadRootEnv } from "./load-env";

/**
 * Write the fourteen whole tables onto resources and combinations.
 * A name like Tisch 4.1 is an old segment and is retired onto Tisch 4.
 *
 *   pnpm db:ensure-floor-tables
 *     Local only. Looks for the location named Äppelallee (Biebrich).
 *
 *   FLOOR_TABLES_CONFIRM=1 pnpm db:ensure-floor-tables
 *     Loads .env.production.local and writes onto the single active location.
 */
loadRootEnv();
const confirmed = process.env.FLOOR_TABLES_CONFIRM === "1";
if (confirmed) loadProductionOperatorEnv();

const migrateUrl = process.env.DATABASE_URL_MIGRATE;
const localDatabase = Boolean(
  migrateUrl?.includes("127.0.0.1") || migrateUrl?.includes("localhost"),
);
if (!migrateUrl || (!confirmed && !localDatabase)) {
  throw new Error("Refusing to update a non-local database. Set FLOOR_TABLES_CONFIRM=1 to write the production location.");
}

const client = new pg.Client({ connectionString: migrateUrl });
await client.connect();
await client.query("begin");

const locations = confirmed
  ? await client.query<{ tenant_id: string; location_id: string; name: string }>(
      `select tenant_id, id as location_id, name
       from locations
       where status = 'active'
       order by created_at`,
    )
  : await client.query<{ tenant_id: string; location_id: string; name: string }>(
      `select distinct tenant_id, id as location_id, name
       from locations
       where name = 'Äppelallee (Biebrich)' and status = 'active'`,
    );
if (confirmed && locations.rowCount !== 1) {
  await client.query("rollback");
  throw new Error(`Expected one active location, found ${locations.rowCount ?? 0}.`);
}
if (confirmed) {
  console.log(`Writing floor tables for ${locations.rows[0]!.name}.`);
}
const modules = floorModules();
const names = modules.map((module) => module.name);

for (const location of locations.rows) {
  const resourceIds = new Map<string, string>();
  const comboIds = new Map<string, string>();
  for (const module of modules) {
    const name = module.name;
    const existing = await client.query<{ id: string }>(
      `select id from resources where tenant_id = $1 and location_id = $2 and name = $3 order by created_at limit 1`,
      [location.tenant_id, location.location_id, name],
    );
    const resourceId = existing.rows[0]?.id ?? randomUUID();
    if (existing.rows[0]) {
      await client.query(
        `update resources set capacity_children = $2, status = 'active' where id = $1`,
        [resourceId, module.seats],
      );
    } else {
      await client.query(
        `insert into resources (id, tenant_id, location_id, name, capacity_children) values ($1, $2, $3, $4, $5)`,
        [resourceId, location.tenant_id, location.location_id, name, module.seats],
      );
    }
    resourceIds.set(name, resourceId);

    const combo = await client.query<{ id: string }>(
      `select id from combinations where tenant_id = $1 and location_id = $2 and name = $3 order by created_at limit 1`,
      [location.tenant_id, location.location_id, name],
    );
    const comboId = combo.rows[0]?.id ?? randomUUID();
    if (combo.rows[0]) {
      await client.query(
        `update combinations set min_children = 1, max_children = $2, max_adults = 40, status = 'active' where id = $1`,
        [comboId, module.seats],
      );
    } else {
      await client.query(
        `insert into combinations (id, tenant_id, location_id, name, min_children, max_children, max_adults) values ($1, $2, $3, $4, 1, $5, 40)`,
        [comboId, location.tenant_id, location.location_id, name, module.seats],
      );
    }
    comboIds.set(name, comboId);
    await client.query(`delete from combination_resources where combination_id = $1`, [comboId]);
    await client.query(
      `insert into combination_resources (tenant_id, combination_id, resource_id) values ($1, $2, $3)`,
      [location.tenant_id, comboId, resourceId],
    );
  }

  await client.query(
    `update combinations set status = 'inactive' where tenant_id = $1 and location_id = $2 and not (name = any($3::text[]))`,
    [location.tenant_id, location.location_id, names],
  );
  await client.query(
    `update resources set status = 'inactive'
     where tenant_id = $1 and location_id = $2 and name ~ '^Tisch [0-9]+\\.[0-9]+$'`,
    [location.tenant_id, location.location_id],
  );
  const seated = await client.query<{
    reservation_id: string;
    local_date: string;
    children_count: number;
    toddler_count: number;
    adult_count: number;
    occ_start: Date;
    occ_end: Date;
    organizer_name: string;
  }>(
    `select distinct res.id as reservation_id, res.local_date::text as local_date,
            res.children_count, res.toddler_count, res.adult_count, res.organizer_name,
            lower(a.occupancy) as occ_start, upper(a.occupancy) as occ_end
     from allocations a
     join resources r on r.id = a.resource_id
     join reservations res on res.id = a.reservation_id
     where r.tenant_id = $1 and r.location_id = $2 and r.name ~ '^Tisch [0-9]+\\.[0-9]+$'`,
    [location.tenant_id, location.location_id],
  );
  if (seated.rows.length > 0) {
    await client.query(
      `delete from allocations a
       using resources r
       where a.resource_id = r.id
         and r.tenant_id = $1 and r.location_id = $2
         and r.name ~ '^Tisch [0-9]+\\.[0-9]+$'`,
      [location.tenant_id, location.location_id],
    );
    const byDate = new Map<string, typeof seated.rows>();
    for (const row of seated.rows) {
      const list = byDate.get(row.local_date) ?? [];
      list.push(row);
      byDate.set(row.local_date, list);
    }
    for (const [serviceDate, parties] of byDate) {
      const plan = planSeating({
        serviceDate,
        timeZone: "Europe/Berlin",
        now: new Date().toISOString(),
        parties: parties.map((row) => ({
          id: row.reservation_id,
          children: row.children_count + row.toddler_count + row.adult_count,
          start: row.occ_start.toISOString(),
          end: row.occ_end.toISOString(),
          modules: [],
          revise: false,
        })),
      });
      if (plan.unplaced.length > 0) {
        throw new Error(`Could not seat ${plan.unplaced.length} parties on ${serviceDate} with whole tables.`);
      }
      for (const assignment of plan.assignments) {
        const row = parties.find((item) => item.reservation_id === assignment.id);
        if (!row) continue;
        const tables = [...new Set(assignment.modules.map((module) => module.table))];
        for (const table of tables) {
          const resourceId = resourceIds.get(`Tisch ${table}`);
          if (!resourceId) throw new Error(`Missing Tisch ${table}`);
          await client.query(
            `insert into allocations (tenant_id, location_id, reservation_id, resource_id, occupancy)
             values ($1, $2, $3, $4, tstzrange($5, $6, '[)'))`,
            [
              location.tenant_id,
              location.location_id,
              row.reservation_id,
              resourceId,
              row.occ_start.toISOString(),
              row.occ_end.toISOString(),
            ],
          );
        }
        console.log(`Seated ${row.organizer_name} on ${tables.map((table) => `T${table}`).join(", ")}.`);
      }
    }
  }

  const oversized = await client.query<{
    reservation_id: string;
    children_count: number;
    occupancy: string;
  }>(
    `select res.id as reservation_id, res.children_count, a.occupancy::text as occupancy
     from reservations res
     join allocations a on a.reservation_id = res.id
     join resources r on r.id = a.resource_id
     where res.tenant_id = $1 and res.location_id = $2 and res.status <> 'cancelled'
       and res.children_count > r.capacity_children
       and (select count(*) from allocations where reservation_id = res.id) = 1`,
    [location.tenant_id, location.location_id],
  );

  for (const row of oversized.rows) {
    const target = await client.query<{ id: string; name: string }>(
      `select r.id, r.name
       from resources r
       where r.tenant_id = $1 and r.location_id = $2 and r.status = 'active' and r.capacity_children >= $3
         and not exists (
           select 1 from allocations other
           where other.resource_id = r.id
             and other.reservation_id <> $4
             and other.occupancy && $5::tstzrange
         )
       order by r.capacity_children, r.name
       limit 1`,
      [location.tenant_id, location.location_id, row.children_count, row.reservation_id, row.occupancy],
    );
    const chosen = target.rows[0];
    const comboId = chosen ? comboIds.get(chosen.name) : undefined;
    if (!chosen || !comboId) {
      console.log(`Left ${row.reservation_id} on its tables; no single table holds ${row.children_count}`);
      continue;
    }
    await client.query(`update allocations set resource_id = $2 where reservation_id = $1`, [row.reservation_id, chosen.id]);
    await client.query(`update reservations set combination_id = $2 where id = $1`, [row.reservation_id, comboId]);
    console.log(`Moved ${row.reservation_id} to ${chosen.name}`);
  }

  await client.query(
    `update reservations res
     set combination_id = chosen.combination_id
     from (
       select res2.id as reservation_id, c.id as combination_id
       from reservations res2
       join allocations a on a.reservation_id = res2.id
       join resources r on r.id = a.resource_id
       join combinations c
         on c.tenant_id = res2.tenant_id
        and c.location_id = res2.location_id
        and c.name = r.name
        and c.status = 'active'
       where res2.tenant_id = $1
         and res2.location_id = $2
         and (select count(*) from allocations where reservation_id = res2.id) = 1
     ) chosen
     where res.id = chosen.reservation_id
       and res.combination_id is distinct from chosen.combination_id`,
    [location.tenant_id, location.location_id],
  );
}

await client.query("commit");
await client.end();
console.log("Floor tables match the drawn seats.");
