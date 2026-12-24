-- The shared Annahme becomes three package rules. Saved subject and text move with it.

INSERT INTO mail_rules (
  tenant_id, key, label, event, enabled, subject, body, schedule_days_before, schedule_minute_of_day
)
SELECT
  mail_rules.tenant_id,
  v.key,
  v.label,
  mail_rules.event,
  mail_rules.enabled,
  mail_rules.subject,
  mail_rules.body,
  NULL,
  NULL
FROM mail_rules
CROSS JOIN (
  VALUES
    ('confirmation_comfort'::text, 'Annahme Comfort'::text),
    ('confirmation_deluxe'::text, 'Annahme Deluxe'::text),
    ('confirmation_kita'::text, 'Annahme Kita'::text)
) AS v(key, label)
WHERE mail_rules.key = 'confirmation'
ON CONFLICT (tenant_id, key) DO UPDATE SET
  label = EXCLUDED.label,
  enabled = EXCLUDED.enabled,
  subject = EXCLUDED.subject,
  body = EXCLUDED.body,
  updated_at = now();

DELETE FROM mail_rules WHERE key = 'confirmation';
