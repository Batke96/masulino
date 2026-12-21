-- Automatic mail rules may use any catalog event. The four original keys stay.
-- New system rules for intake, reschedule, and applications start switched off.

ALTER TABLE mail_rules DROP CONSTRAINT IF EXISTS mail_rules_key_check;
ALTER TABLE mail_rules DROP CONSTRAINT IF EXISTS mail_rules_event_check;
ALTER TABLE mail_rules DROP CONSTRAINT IF EXISTS mail_rules_check;
ALTER TABLE mail_rules DROP CONSTRAINT IF EXISTS mail_rules_check1;
ALTER TABLE mail_rules DROP CONSTRAINT IF EXISTS mail_rules_check2;
ALTER TABLE mail_rules DROP CONSTRAINT IF EXISTS mail_rules_check3;

ALTER TABLE mail_rules
  ADD CONSTRAINT mail_rules_key_len CHECK (char_length(key) BETWEEN 1 AND 80),
  ADD CONSTRAINT mail_rules_event_catalog CHECK (event IN (
    'reservation.confirmed',
    'reservation.reminder',
    'website_request.rejected',
    'reservation.cancelled',
    'website_request.received',
    'reservation.rescheduled',
    'website_application.received'
  )),
  ADD CONSTRAINT mail_rules_schedule CHECK (
    (event = 'reservation.reminder' AND schedule_days_before IS NOT NULL AND schedule_minute_of_day IS NOT NULL)
    OR (event <> 'reservation.reminder' AND schedule_days_before IS NULL AND schedule_minute_of_day IS NULL)
  );

INSERT INTO mail_rules (
  tenant_id, key, label, event, enabled, subject, body, schedule_days_before, schedule_minute_of_day
)
SELECT t.id, v.key, v.label, v.event, false, v.subject, v.body, NULL, NULL
FROM tenants t
CROSS JOIN (
  VALUES
    (
      'intake'::text,
      'Eingang'::text,
      'website_request.received'::text,
      'Ihre Anfrage ist eingegangen'::text,
      $intake$Hallo {Name},

wir haben Ihre Anfrage für den {Termin} ({Paket}) erhalten.

Viele Grüße
Ihr Masulino-Team$intake$
    ),
    (
      'reschedule'::text,
      'Verschiebung'::text,
      'reservation.rescheduled'::text,
      'Ihr Termin wurde verschoben'::text,
      $reschedule$Hallo {Name},

Ihre Buchung ({Paket}) ist jetzt am {Termin}.

Stornierungen und Terminänderungen bitte telefonisch oder per E-Mail an info@masulino.de. Bis 7 Tage vor dem Termin ist eine kostenfreie Stornierung möglich. Bei späterer Absage oder Nichterscheinen behalten wir uns vor, die vereinbarte Leistung ganz oder teilweise in Rechnung zu stellen. Umbuchungen auf einen anderen Termin sind nach Verfügbarkeit möglich und gelten als neue Vereinbarung.

Viele Grüße
Ihr Masulino-Team$reschedule$
    ),
    (
      'application'::text,
      'Bewerbung'::text,
      'website_application.received'::text,
      'Ihre Bewerbung ist eingegangen'::text,
      $application$Hallo {Name},

wir haben Ihre Bewerbung als {Stelle} erhalten.

Viele Grüße
Ihr Masulino-Team$application$
    )
) AS v(key, label, event, subject, body)
ON CONFLICT (tenant_id, key) DO NOTHING;
