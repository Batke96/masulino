-- Weekend, public holidays, Christmas Eve and New Year use 10:00-14:00 and 15:00-19:00.
-- Future reservations and open website requests move onto those windows.

CREATE OR REPLACE FUNCTION app.hessian_holiday(d date) RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  y integer := extract(year from d)::integer;
  a integer;
  b integer;
  c integer;
  dvar integer;
  e integer;
  f integer;
  g integer;
  h integer;
  i integer;
  k integer;
  l integer;
  m integer;
  month integer;
  day integer;
  easter date;
BEGIN
  a := y % 19;
  b := y / 100;
  c := y % 100;
  dvar := b / 4;
  e := b % 4;
  f := (b + 8) / 25;
  g := (b - f + 1) / 3;
  h := (19 * a + b - dvar - g + 15) % 30;
  i := c / 4;
  k := c % 4;
  l := (32 + 2 * e + 2 * i - h - k) % 7;
  m := (a + 11 * h + 22 * l) / 451;
  month := (h + l - 7 * m + 114) / 31;
  day := ((h + l - 7 * m + 114) % 31) + 1;
  easter := make_date(y, month, day);
  RETURN d IN (
    make_date(y, 1, 1),
    easter - 2,
    easter + 1,
    make_date(y, 5, 1),
    easter + 39,
    easter + 50,
    easter + 60,
    make_date(y, 10, 3),
    make_date(y, 12, 25),
    make_date(y, 12, 26)
  );
END;
$$;

CREATE OR REPLACE FUNCTION app.two_slot_birthday_day(d date) RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT extract(isodow from d) IN (6, 7)
    OR app.hessian_holiday(d)
    OR to_char(d, 'MM-DD') IN ('12-24', '01-01');
$$;

DO $$
DECLARE
  rec record;
  start_clock time;
  new_start time;
  new_end time;
  tz text;
  buffer_before integer;
  buffer_after integer;
  occ_start timestamptz;
  occ_end timestamptz;
BEGIN
  FOR rec IN
    SELECT r.id, r.location_id, r.local_date, r.starts_at, l.timezone
    FROM reservations r
    JOIN locations l ON l.id = r.location_id
    JOIN packages p ON p.id = r.package_id
    WHERE r.local_date >= (now() AT TIME ZONE 'Europe/Berlin')::date
      AND r.status IN ('requested', 'confirmed')
      AND app.two_slot_birthday_day(r.local_date)
      AND (
        p.public_code IN ('comfort', 'deluxe')
        OR r.package_name_snapshot ~* 'comfort|deluxe|geburtstag'
      )
  LOOP
    tz := rec.timezone;
    start_clock := (rec.starts_at AT TIME ZONE tz)::time;
    IF start_clock < time '15:00' THEN
      new_start := time '10:00';
      new_end := time '14:00';
    ELSE
      new_start := time '15:00';
      new_end := time '19:00';
    END IF;
    SELECT coalesce(vr.buffer_before_minutes, 0), coalesce(vr.buffer_after_minutes, 0)
      INTO buffer_before, buffer_after
    FROM venue_rules vr
    WHERE vr.location_id = rec.location_id AND vr.status = 'published'
    LIMIT 1;
    buffer_before := coalesce(buffer_before, 0);
    buffer_after := coalesce(buffer_after, 0);
    UPDATE reservations
    SET starts_at = ((rec.local_date + new_start) AT TIME ZONE tz),
        ends_at = ((rec.local_date + new_end) AT TIME ZONE tz),
        version = version + 1,
        updated_at = now()
    WHERE id = rec.id;
    occ_start := ((rec.local_date + new_start) AT TIME ZONE tz) - make_interval(mins => buffer_before);
    occ_end := ((rec.local_date + new_end) AT TIME ZONE tz) + make_interval(mins => buffer_after);
    BEGIN
      UPDATE allocations
      SET occupancy = tstzrange(occ_start, occ_end, '[)')
      WHERE reservation_id = rec.id;
    EXCEPTION WHEN exclusion_violation THEN
      NULL;
    END;
  END LOOP;
END;
$$;

UPDATE website_booking_requests
SET payload = jsonb_set(
  payload,
  '{zeitfenster}',
  to_jsonb(
    CASE
      WHEN left(payload->>'zeitfenster', 5) < '15:00' THEN '10:00–14:00 Uhr'
      ELSE '15:00–19:00 Uhr'
    END
  )
)
WHERE kind = 'geburtstag'
  AND status IN ('angefragt', 'bearbeitet')
  AND (payload->>'datum')::date >= (now() AT TIME ZONE 'Europe/Berlin')::date
  AND app.two_slot_birthday_day((payload->>'datum')::date);

DROP FUNCTION app.two_slot_birthday_day(date);
DROP FUNCTION app.hessian_holiday(date);
