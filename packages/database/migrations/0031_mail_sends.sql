-- Immutable proof that SMTP accepted a system mail. HTML is not stored.

CREATE TABLE mail_sends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  outbox_job_id uuid NOT NULL REFERENCES outbox_jobs(id),
  job_type text NOT NULL,
  kind text NOT NULL,
  recipient text NOT NULL,
  reservation_id uuid,
  request_id uuid,
  reference text NOT NULL DEFAULT '',
  subject text NOT NULL DEFAULT '',
  payload jsonb NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, outbox_job_id)
);

CREATE INDEX mail_sends_reservation ON mail_sends (tenant_id, reservation_id)
  WHERE reservation_id IS NOT NULL;
CREATE INDEX mail_sends_request ON mail_sends (tenant_id, request_id)
  WHERE request_id IS NOT NULL;

ALTER TABLE mail_sends ENABLE ROW LEVEL SECURITY;
ALTER TABLE mail_sends FORCE ROW LEVEL SECURITY;

CREATE POLICY mail_sends_tenant_select ON mail_sends FOR SELECT
  USING (
    current_user = 'masulino_app'
    AND app.context() = 'tenant'
    AND tenant_id = app.current_tenant_id()
  );

CREATE POLICY mail_sends_worker_select ON mail_sends FOR SELECT
  USING (current_user = 'masulino_worker');

CREATE POLICY mail_sends_worker_insert ON mail_sends FOR INSERT
  WITH CHECK (current_user = 'masulino_worker' AND app.context() = 'worker');

CREATE TRIGGER mail_sends_append_only
  BEFORE UPDATE OR DELETE ON mail_sends
  FOR EACH ROW EXECUTE FUNCTION app.prevent_mutation();

GRANT SELECT ON mail_sends TO masulino_app;
GRANT SELECT, INSERT ON mail_sends TO masulino_worker;

INSERT INTO mail_sends (
  tenant_id, outbox_job_id, job_type, kind, recipient, reservation_id, request_id,
  reference, subject, payload, sent_at
)
SELECT
  job.tenant_id,
  job.id,
  job.job_type,
  coalesce(nullif(job.payload->>'kind', ''), job.job_type),
  coalesce(job.payload->>'to', ''),
  CASE
    WHEN job.payload->>'reservationId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN (job.payload->>'reservationId')::uuid
    ELSE NULL
  END,
  CASE
    WHEN job.idempotency_key ~* '^website_request\.(rejection|received):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
    THEN substring(job.idempotency_key from '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}')::uuid
    ELSE NULL
  END,
  coalesce(job.payload->>'reference', ''),
  coalesce(job.payload->>'templateSubject', ''),
  job.payload,
  job.created_at
FROM outbox_jobs AS job
WHERE job.status = 'succeeded'
  AND job.job_type IN (
    'reservation.confirmation',
    'reservation.reminder',
    'reservation.cancellation',
    'website_request.rejection',
    'website_request.received',
    'reservation.rescheduled',
    'website_application.received',
    'mail.rule'
  )
ON CONFLICT (tenant_id, outbox_job_id) DO NOTHING;
