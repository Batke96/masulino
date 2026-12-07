-- Masulino migration 0015
-- Nachladen remembers the last ready2order day it has fully read.
-- An empty stretch still moves the mark, so the next call continues.

CREATE TABLE pos.sync_state (
  tenant_id uuid NOT NULL,
  location_id uuid NOT NULL,
  covered_through date NOT NULL,
  PRIMARY KEY (tenant_id, location_id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);

COMMENT ON TABLE pos.sync_state IS 'Last ready2order day Nachladen has fully read for a location.';

ALTER TABLE pos.sync_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos.sync_state FORCE ROW LEVEL SECURITY;

CREATE POLICY sync_state_tenant ON pos.sync_state
  FOR ALL
  USING (app.context() = 'tenant' AND tenant_id = app.current_tenant_id())
  WITH CHECK (app.context() = 'tenant' AND tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT, UPDATE ON pos.sync_state TO masulino_app;
