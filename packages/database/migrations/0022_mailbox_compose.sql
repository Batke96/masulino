-- Manual mailbox signature and compose templates. Automatic booking mail stays in mail_rules.

CREATE TABLE mailbox_signature (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id),
  body text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mailbox_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  subject text NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 200),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 8000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name)
);

ALTER TABLE mailbox_signature ENABLE ROW LEVEL SECURITY;
ALTER TABLE mailbox_signature FORCE ROW LEVEL SECURITY;
ALTER TABLE mailbox_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE mailbox_templates FORCE ROW LEVEL SECURITY;

CREATE POLICY mailbox_signature_tenant ON mailbox_signature
  FOR ALL
  USING (app.context() = 'tenant' AND tenant_id = app.current_tenant_id())
  WITH CHECK (app.context() = 'tenant' AND tenant_id = app.current_tenant_id());

CREATE POLICY mailbox_templates_tenant ON mailbox_templates
  FOR ALL
  USING (app.context() = 'tenant' AND tenant_id = app.current_tenant_id())
  WITH CHECK (app.context() = 'tenant' AND tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON mailbox_signature TO masulino_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON mailbox_templates TO masulino_app;
