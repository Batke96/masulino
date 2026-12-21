-- Location switch for automatic website intake. Off keeps the staff accept step.

CREATE TABLE reservation_intake_settings (
  tenant_id uuid NOT NULL,
  location_id uuid NOT NULL,
  auto_accept boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, location_id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);

ALTER TABLE reservation_intake_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservation_intake_settings FORCE ROW LEVEL SECURITY;

CREATE POLICY reservation_intake_settings_tenant ON reservation_intake_settings
  FOR ALL
  USING (app.context() = 'tenant' AND tenant_id = app.current_tenant_id())
  WITH CHECK (app.context() = 'tenant' AND tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON reservation_intake_settings TO masulino_app;
