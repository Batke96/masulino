import pg from "pg";
import { loadProductionOperatorEnv } from "./load-env";

/**
 * Cancels the four sample visits on 2026-12-09 and frees their tables.
 * No cancellation mail is queued.
 *
 *   SAMPLE_BOOKINGS_CONFIRM=2026-12-09 pnpm exec tsx scripts/cancel-sample-bookings.ts
 */
const DATE = "2026-12-09";
const expected = [
  { name: "Familie Beispiel", children: 8, adults: 4, time: "14:00", tables: ["Tisch 1.1"] },
  { name: "Familie Müller", children: 10, adults: 6, time: "14:30", tables: ["Tisch 7.1", "Tisch 7.2"] },
  { name: "Familie Schmidt", children: 8, adults: 4, time: "14:30", tables: ["Tisch 3.1"] },
  { name: "Familie Weber", children: 12, adults: 5, time: "14:30", tables: ["Tisch 10.1", "Tisch 10.2"] },
] as const;

if (process.env.SAMPLE_BOOKINGS_CONFIRM !== DATE) {
  throw new Error(`Refusing. Set SAMPLE_BOOKINGS_CONFIRM=${DATE} to cancel the four sample bookings.`);
}

loadProductionOperatorEnv();
const migrateUrl = process.env.DATABASE_URL_MIGRATE ?? "";
if (migrateUrl.includes("127.0.0.1") || migrateUrl.includes("localhost")) {
  throw new Error("Refusing a local database.");
}

type Row = {
  id: string;
  organizer_name: string;
  children_count: number;
  adult_count: number;
  status: string;
  local_time: string;
  tables: string[];
};

const client = new pg.Client({ connectionString: migrateUrl });
await client.connect();

try {
  const found = await client.query<Row>(
    `select r.id, r.organizer_name, r.children_count, r.adult_count, r.status,
            to_char(r.starts_at at time zone 'Europe/Berlin', 'HH24:MI') as local_time,
            coalesce(array_agg(distinct res.name order by res.name) filter (where res.name is not null), '{}') as tables
     from reservations r
     left join allocations a on a.reservation_id = r.id
     left join resources res on res.id = a.resource_id
     where r.local_date = $1::date
       and r.status <> 'cancelled'
       and r.organizer_name = any($2::text[])
     group by r.id`,
    [DATE, expected.map((row) => row.name)],
  );

  const lines = found.rows.map(
    (row) =>
      `${row.organizer_name} ${row.local_time} ${row.children_count}/${row.adult_count} ${row.tables.join("+")} ${row.status}`,
  );
  if (found.rowCount !== expected.length) {
    throw new Error(`Expected ${expected.length} open sample bookings, found ${found.rowCount ?? 0}.\n${lines.join("\n")}`);
  }

  const ids: string[] = [];
  for (const want of expected) {
    const row = found.rows.find(
      (item) =>
        item.organizer_name === want.name &&
        item.children_count === want.children &&
        item.adult_count === want.adults &&
        item.local_time === want.time &&
        item.tables.length === want.tables.length &&
        want.tables.every((table, index) => item.tables[index] === table),
    );
    if (!row) {
      throw new Error(`No exact row for ${want.name} ${want.time} ${want.tables.join("+")}.\n${lines.join("\n")}`);
    }
    ids.push(row.id);
  }

  await client.query("begin");
  await client.query(`delete from allocations where reservation_id = any($1::uuid[])`, [ids]);
  const updated = await client.query<{ organizer_name: string }>(
    `update reservations
     set status = 'cancelled', version = version + 1, updated_at = now()
     where id = any($1::uuid[]) and status <> 'cancelled'
     returning organizer_name`,
    [ids],
  );
  await client.query(
    `update outbox_jobs
     set status = 'failed', last_error = 'invalidated', locked_at = null
     where status in ('pending', 'claimed')
       and job_type in ('reservation.reminder', 'reservation.cancellation')
       and payload->>'reservationId' = any($1::text[])`,
    [ids],
  );
  const remaining = await client.query<{ allocations: string; cancelled: string }>(
    `select
       (select count(*) from allocations where reservation_id = any($1::uuid[]))::text as allocations,
       (select count(*) from reservations where id = any($1::uuid[]) and status = 'cancelled')::text as cancelled`,
    [ids],
  );
  const check = remaining.rows[0];
  if (updated.rowCount !== expected.length || check?.allocations !== "0" || check.cancelled !== String(expected.length)) {
    await client.query("rollback");
    throw new Error(
      `Refusing to commit. Updated ${updated.rowCount ?? 0}, cancelled ${check?.cancelled ?? "?"}, allocations left ${check?.allocations ?? "?"}.`,
    );
  }
  await client.query("commit");
  console.log(updated.rows.map((row) => row.organizer_name).sort().join("\n"));
  console.log("Cancelled 4 sample bookings. No cancellation mail was queued.");
} catch (error) {
  try {
    await client.query("rollback");
  } catch {
    // No open transaction, or the connection already closed it.
  }
  throw error;
} finally {
  await client.end();
}
