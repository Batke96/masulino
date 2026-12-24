-- ON CONFLICT needs SELECT. The worker reads mail_sends only to keep the insert idempotent.

GRANT SELECT, INSERT ON mail_sends TO masulino_worker;

DROP POLICY IF EXISTS mail_sends_worker_select ON mail_sends;
CREATE POLICY mail_sends_worker_select ON mail_sends FOR SELECT
  USING (current_user = 'masulino_worker');
