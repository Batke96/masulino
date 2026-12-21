-- Personal roster independent of login. Availability, exceptions, rules,
-- week plans, shifts, and punches hang on employee_id. The older
-- principal-keyed workforce tables stay untouched.

CREATE TABLE workforce_employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  location_id uuid NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  email text,
  role text NOT NULL CHECK (role IN ('mitarbeiter', 'schichtleiter', 'leitung', 'reinigungskraft')),
  target_hours integer NOT NULL CHECK (target_hours BETWEEN 0 AND 99),
  max_hours integer NOT NULL CHECK (max_hours BETWEEN 1 AND 99),
  priority text NOT NULL CHECK (priority IN ('bedarf', 'standard', 'bevorzugt')),
  skills jsonb NOT NULL,
  principal_id uuid,
  status text NOT NULL CHECK (status IN ('active', 'removed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id),
  CHECK (max_hours >= target_hours),
  CHECK (email IS NULL OR (char_length(email) BETWEEN 3 AND 200 AND email = lower(email)))
);

CREATE UNIQUE INDEX workforce_employees_email_active
  ON workforce_employees (tenant_id, email)
  WHERE email IS NOT NULL AND status = 'active';

CREATE TABLE workforce_employee_availability (
  tenant_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  weekday text NOT NULL CHECK (weekday IN ('mo', 'di', 'mi', 'do', 'fr', 'sa', 'so')),
  available boolean NOT NULL,
  from_minute integer NOT NULL CHECK (from_minute >= 0 AND from_minute < 1440),
  to_minute integer NOT NULL CHECK (to_minute > from_minute AND to_minute <= 1440),
  PRIMARY KEY (employee_id, weekday),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES workforce_employees (tenant_id, id)
);

CREATE TABLE workforce_employee_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('ganztags', 'vormittags', 'nachmittags', 'urlaub', 'zusatz')),
  weekdays text[],
  from_minute integer,
  to_minute integer,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES workforce_employees (tenant_id, id),
  CHECK (end_date >= start_date),
  CHECK (
    (kind = 'zusatz' AND weekdays IS NOT NULL AND from_minute IS NOT NULL AND to_minute IS NOT NULL
      AND from_minute >= 0 AND to_minute > from_minute AND to_minute <= 1440)
    OR (kind <> 'zusatz' AND weekdays IS NULL AND from_minute IS NULL AND to_minute IS NULL)
  )
);

CREATE TABLE workforce_roster_rules (
  tenant_id uuid NOT NULL,
  location_id uuid NOT NULL,
  rules jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, location_id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);

CREATE TABLE workforce_roster_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  location_id uuid NOT NULL,
  week_id text NOT NULL CHECK (week_id ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  status text NOT NULL CHECK (status IN ('entwurf', 'veroeffentlicht')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (location_id, week_id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);

CREATE TABLE workforce_roster_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  local_date date NOT NULL,
  start_minute integer NOT NULL CHECK (start_minute >= 0 AND start_minute < 1440),
  end_minute integer NOT NULL CHECK (end_minute > start_minute AND end_minute <= 1440),
  kind text NOT NULL CHECK (kind IN ('service', 'cleaning')),
  origin text NOT NULL CHECK (origin IN ('manuell', 'vorschlag', 'reinigung', 'vorlage')),
  note text,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, plan_id) REFERENCES workforce_roster_plans (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES workforce_employees (tenant_id, id)
);

CREATE TABLE workforce_roster_punches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  location_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  local_date date NOT NULL,
  start_minute integer NOT NULL CHECK (start_minute >= 0 AND start_minute < 1440),
  end_minute integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES workforce_employees (tenant_id, id),
  CHECK (end_minute IS NULL OR (end_minute > start_minute AND end_minute <= 1440))
);

CREATE TABLE workforce_roster_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  punch_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  field text NOT NULL CHECK (field IN ('start', 'end')),
  from_minute integer,
  to_minute integer NOT NULL CHECK (to_minute >= 0 AND to_minute <= 1440),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  status text NOT NULL CHECK (status IN ('offen', 'genehmigt', 'abgelehnt')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, punch_id) REFERENCES workforce_roster_punches (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES workforce_employees (tenant_id, id)
);

ALTER TABLE staff_invitations
  ADD COLUMN employee_id uuid;

ALTER TABLE staff_invitations
  ADD CONSTRAINT staff_invitations_employee
  FOREIGN KEY (tenant_id, employee_id) REFERENCES workforce_employees (tenant_id, id);

DROP FUNCTION IF EXISTS app.lookup_invitation(text);

CREATE FUNCTION app.lookup_invitation(p_token_hash text)
RETURNS TABLE (
  id uuid,
  tenant_id uuid,
  email text,
  role_key text,
  location_id uuid,
  expires_at timestamptz,
  employee_id uuid
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT id, tenant_id, email, role_key, location_id, expires_at, employee_id
  FROM staff_invitations
  WHERE token_hash = p_token_hash
    AND accepted_at IS NULL
    AND revoked_at IS NULL
    AND expires_at > now()
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION app.lookup_invitation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.lookup_invitation(text) TO masulino_app;

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'workforce_employees',
    'workforce_employee_availability',
    'workforce_employee_exceptions',
    'workforce_roster_rules',
    'workforce_roster_plans',
    'workforce_roster_shifts',
    'workforce_roster_punches',
    'workforce_roster_corrections'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (app.context() = ''tenant'' AND tenant_id = app.current_tenant_id()) WITH CHECK (app.context() = ''tenant'' AND tenant_id = app.current_tenant_id())',
      table_name || '_tenant',
      table_name
    );
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  workforce_employees,
  workforce_employee_availability,
  workforce_employee_exceptions,
  workforce_roster_rules,
  workforce_roster_plans,
  workforce_roster_shifts,
  workforce_roster_punches,
  workforce_roster_corrections
  TO masulino_app;
