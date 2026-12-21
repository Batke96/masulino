-- 0011 removed guest tokens and preparation sheets. Recreate them for the mail edit link
-- and the frozen Tagesmappe. Guest edit links stay valid until 15:00 the day before.

CREATE TABLE IF NOT EXISTS booking_access_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  location_id uuid NOT NULL,
  reservation_id uuid NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('exchange', 'session', 'edit')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, reservation_id) REFERENCES reservations (tenant_id, id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS booking_access_tokens_reservation_idx
  ON booking_access_tokens (tenant_id, reservation_id);

ALTER TABLE booking_access_tokens DROP CONSTRAINT IF EXISTS booking_access_tokens_purpose_check;
ALTER TABLE booking_access_tokens
  ADD CONSTRAINT booking_access_tokens_purpose_check
  CHECK (purpose IN ('exchange', 'session', 'edit'));

CREATE TABLE IF NOT EXISTS preparation_sheets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  location_id uuid NOT NULL,
  local_date date NOT NULL,
  generated_at timestamptz NOT NULL DEFAULT now(),
  lines jsonb NOT NULL,
  snapshot jsonb,
  UNIQUE (tenant_id, location_id, local_date),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);

ALTER TABLE preparation_sheets
  ADD COLUMN IF NOT EXISTS snapshot jsonb;

CREATE OR REPLACE FUNCTION app.lookup_booking_token(p_token_hash text)
RETURNS TABLE (
  id uuid,
  tenant_id uuid,
  location_id uuid,
  reservation_id uuid,
  purpose text,
  expires_at timestamptz,
  consumed_at timestamptz,
  revoked_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT id, tenant_id, location_id, reservation_id, purpose, expires_at, consumed_at, revoked_at
  FROM booking_access_tokens
  WHERE token_hash = p_token_hash
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION app.lookup_booking_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.lookup_booking_token(text) TO masulino_app;

ALTER TABLE booking_access_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_access_tokens FORCE ROW LEVEL SECURITY;
ALTER TABLE preparation_sheets ENABLE ROW LEVEL SECURITY;
ALTER TABLE preparation_sheets FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS booking_access_tokens_tenant ON booking_access_tokens;
CREATE POLICY booking_access_tokens_tenant ON booking_access_tokens
  FOR ALL
  USING (app.context() = 'tenant' AND tenant_id = app.current_tenant_id())
  WITH CHECK (app.context() = 'tenant' AND tenant_id = app.current_tenant_id());

DROP POLICY IF EXISTS preparation_sheets_tenant ON preparation_sheets;
CREATE POLICY preparation_sheets_tenant ON preparation_sheets
  FOR ALL
  USING (app.context() = 'tenant' AND tenant_id = app.current_tenant_id())
  WITH CHECK (app.context() = 'tenant' AND tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON booking_access_tokens, preparation_sheets TO masulino_app;
