-- Reusable mail images. Fixed templates do not reference these uploads yet.
-- SVG stays for the preview. The send copy is PNG.

CREATE TABLE mailbox_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  content_type text NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg', 'image/svg+xml')),
  preview bytea NOT NULL,
  send_png bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name)
);

ALTER TABLE mailbox_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE mailbox_assets FORCE ROW LEVEL SECURITY;

CREATE POLICY mailbox_assets_tenant ON mailbox_assets
  FOR ALL
  USING (app.context() = 'tenant' AND tenant_id = app.current_tenant_id())
  WITH CHECK (app.context() = 'tenant' AND tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON mailbox_assets TO masulino_app;
