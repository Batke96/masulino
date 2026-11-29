-- Public website intake: applications, idempotency on booking requests.

ALTER TABLE website_booking_requests
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS payload_hash text;

CREATE UNIQUE INDEX IF NOT EXISTS website_booking_requests_idempotency_idx
  ON website_booking_requests (tenant_id, location_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS website_booking_requests_payload_hash_idx
  ON website_booking_requests (tenant_id, location_id, payload_hash, received_at DESC)
  WHERE payload_hash IS NOT NULL;

CREATE TABLE website_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  location_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('eingegangen')),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  idempotency_key text,
  payload_hash text,
  received_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);

CREATE UNIQUE INDEX website_applications_idempotency_idx
  ON website_applications (tenant_id, location_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX website_applications_payload_hash_idx
  ON website_applications (tenant_id, location_id, payload_hash, received_at DESC)
  WHERE payload_hash IS NOT NULL;

CREATE INDEX website_applications_open_idx
  ON website_applications (tenant_id, location_id, received_at DESC);

COMMENT ON TABLE website_applications IS 'Website job applications. Status eingegangen is not a hiring decision.';

ALTER TABLE website_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE website_applications FORCE ROW LEVEL SECURITY;

CREATE POLICY website_applications_tenant ON website_applications
  FOR ALL
  USING (app.context() = 'tenant' AND tenant_id = app.current_tenant_id())
  WITH CHECK (app.context() = 'tenant' AND tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON website_applications TO masulino_app;
