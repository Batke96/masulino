-- Booking mail rules. One row per kind and tenant. The worker cannot read this table;
-- the enqueue copies subject and body onto the outbox job.

CREATE TABLE mail_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  key text NOT NULL CHECK (key IN ('confirmation', 'reminder', 'rejection', 'cancellation')),
  label text NOT NULL,
  event text NOT NULL CHECK (event IN (
    'reservation.confirmed',
    'reservation.reminder',
    'website_request.rejected',
    'reservation.cancelled'
  )),
  enabled boolean NOT NULL DEFAULT true,
  subject text NOT NULL,
  body text NOT NULL,
  schedule_days_before integer,
  schedule_minute_of_day integer,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, key),
  CHECK (
    (key = 'confirmation' AND event = 'reservation.confirmed')
    OR (key = 'reminder' AND event = 'reservation.reminder')
    OR (key = 'rejection' AND event = 'website_request.rejected')
    OR (key = 'cancellation' AND event = 'reservation.cancelled')
  ),
  CHECK (
    (key = 'reminder' AND schedule_days_before IS NOT NULL AND schedule_minute_of_day IS NOT NULL)
    OR (key <> 'reminder' AND schedule_days_before IS NULL AND schedule_minute_of_day IS NULL)
  ),
  CHECK (schedule_days_before IS NULL OR schedule_days_before BETWEEN 0 AND 14),
  CHECK (schedule_minute_of_day IS NULL OR schedule_minute_of_day BETWEEN 0 AND 1439)
);

ALTER TABLE mail_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE mail_rules FORCE ROW LEVEL SECURITY;

CREATE POLICY mail_rules_tenant ON mail_rules
  FOR ALL
  USING (app.context() = 'tenant' AND tenant_id = app.current_tenant_id())
  WITH CHECK (app.context() = 'tenant' AND tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON mail_rules TO masulino_app;

-- Wording matches packages/contracts/src/mail.ts at the time of this migration.
INSERT INTO mail_rules (
  tenant_id, key, label, event, enabled, subject, body, schedule_days_before, schedule_minute_of_day
)
SELECT t.id, v.key, v.label, v.event, true, v.subject, v.body, v.days, v.minute
FROM tenants t
CROSS JOIN (
  VALUES
    (
      'confirmation'::text,
      'Annahme'::text,
      'reservation.confirmed'::text,
      'Bestätigung Ihrer Buchung {Buchung}'::text,
      $confirmation$Hallo {Name},

wir bestätigen Ihre Buchung {Buchung}.
Paket: {Paket}
Termin: {Termin}

Stornierungen und Terminänderungen bitte telefonisch oder per E-Mail an info@masulino.de. Bis 7 Tage vor dem Termin ist eine kostenfreie Stornierung möglich. Bei späterer Absage oder Nichterscheinen behalten wir uns vor, die vereinbarte Leistung ganz oder teilweise in Rechnung zu stellen. Umbuchungen auf einen anderen Termin sind nach Verfügbarkeit möglich und gelten als neue Vereinbarung.

Viele Grüße
Ihr Masulino-Team$confirmation$,
      NULL::integer,
      NULL::integer
    ),
    (
      'reminder'::text,
      'Erinnerung'::text,
      'reservation.reminder'::text,
      'Erinnerung: Buchung {Buchung} morgen'::text,
      $reminder$Hallo {Name},

kurze Erinnerung an Ihre Buchung {Buchung} ({Paket}) am {Termin}.

Stornierungen und Terminänderungen bitte telefonisch oder per E-Mail an info@masulino.de. Bis 7 Tage vor dem Termin ist eine kostenfreie Stornierung möglich. Bei späterer Absage oder Nichterscheinen behalten wir uns vor, die vereinbarte Leistung ganz oder teilweise in Rechnung zu stellen. Umbuchungen auf einen anderen Termin sind nach Verfügbarkeit möglich und gelten als neue Vereinbarung.

Viele Grüße
Ihr Masulino-Team$reminder$,
      1,
      540
    ),
    (
      'rejection'::text,
      'Ablehnung'::text,
      'website_request.rejected'::text,
      'Ihre Anfrage für den {Datum}'::text,
      $rejection$Hallo {Name},

wir können Ihre Anfrage für den {Termin} ({Paket}) leider nicht annehmen.

Grund: {Grund}

Wenn Sie einen anderen Termin wünschen, senden Sie uns gern eine neue Anfrage.

Viele Grüße
Ihr Masulino-Team$rejection$,
      NULL::integer,
      NULL::integer
    ),
    (
      'cancellation'::text,
      'Stornierung'::text,
      'reservation.cancelled'::text,
      'Stornierung Ihrer Buchung {Buchung}'::text,
      $cancellation$Hallo {Name},

Ihre Buchung {Buchung} ({Paket}) am {Termin} wurde storniert.

Stornierungen und Terminänderungen bitte telefonisch oder per E-Mail an info@masulino.de. Bis 7 Tage vor dem Termin ist eine kostenfreie Stornierung möglich. Bei späterer Absage oder Nichterscheinen behalten wir uns vor, die vereinbarte Leistung ganz oder teilweise in Rechnung zu stellen. Umbuchungen auf einen anderen Termin sind nach Verfügbarkeit möglich und gelten als neue Vereinbarung.

Viele Grüße
Ihr Masulino-Team$cancellation$,
      NULL::integer,
      NULL::integer
    )
) AS v(key, label, event, subject, body, days, minute);
