-- Guest mail no longer prints the internal reservation reference.
-- Only rows that still match the wording from 0018 are rewritten.

UPDATE mail_rules
SET subject = 'Bestätigung Ihrer Buchung',
    body = $confirmation$Hallo {Name},

wir bestätigen Ihre Buchung.
Paket: {Paket}
Termin: {Termin}

Stornierungen und Terminänderungen bitte telefonisch oder per E-Mail an info@masulino.de. Bis 7 Tage vor dem Termin ist eine kostenfreie Stornierung möglich. Bei späterer Absage oder Nichterscheinen behalten wir uns vor, die vereinbarte Leistung ganz oder teilweise in Rechnung zu stellen. Umbuchungen auf einen anderen Termin sind nach Verfügbarkeit möglich und gelten als neue Vereinbarung.

Viele Grüße
Ihr Masulino-Team$confirmation$,
    updated_at = now()
WHERE key = 'confirmation'
  AND subject = 'Bestätigung Ihrer Buchung {Buchung}'
  AND body = $old_confirmation$Hallo {Name},

wir bestätigen Ihre Buchung {Buchung}.
Paket: {Paket}
Termin: {Termin}

Stornierungen und Terminänderungen bitte telefonisch oder per E-Mail an info@masulino.de. Bis 7 Tage vor dem Termin ist eine kostenfreie Stornierung möglich. Bei späterer Absage oder Nichterscheinen behalten wir uns vor, die vereinbarte Leistung ganz oder teilweise in Rechnung zu stellen. Umbuchungen auf einen anderen Termin sind nach Verfügbarkeit möglich und gelten als neue Vereinbarung.

Viele Grüße
Ihr Masulino-Team$old_confirmation$;

UPDATE mail_rules
SET subject = 'Erinnerung an Ihre Buchung',
    body = $reminder$Hallo {Name},

kurze Erinnerung an Ihre Buchung ({Paket}) am {Termin}.

Stornierungen und Terminänderungen bitte telefonisch oder per E-Mail an info@masulino.de. Bis 7 Tage vor dem Termin ist eine kostenfreie Stornierung möglich. Bei späterer Absage oder Nichterscheinen behalten wir uns vor, die vereinbarte Leistung ganz oder teilweise in Rechnung zu stellen. Umbuchungen auf einen anderen Termin sind nach Verfügbarkeit möglich und gelten als neue Vereinbarung.

Viele Grüße
Ihr Masulino-Team$reminder$,
    updated_at = now()
WHERE key = 'reminder'
  AND subject = 'Erinnerung: Buchung {Buchung} morgen'
  AND body = $old_reminder$Hallo {Name},

kurze Erinnerung an Ihre Buchung {Buchung} ({Paket}) am {Termin}.

Stornierungen und Terminänderungen bitte telefonisch oder per E-Mail an info@masulino.de. Bis 7 Tage vor dem Termin ist eine kostenfreie Stornierung möglich. Bei späterer Absage oder Nichterscheinen behalten wir uns vor, die vereinbarte Leistung ganz oder teilweise in Rechnung zu stellen. Umbuchungen auf einen anderen Termin sind nach Verfügbarkeit möglich und gelten als neue Vereinbarung.

Viele Grüße
Ihr Masulino-Team$old_reminder$;

UPDATE mail_rules
SET subject = 'Stornierung Ihrer Buchung',
    body = $cancellation$Hallo {Name},

Ihre Buchung ({Paket}) am {Termin} wurde storniert.

Stornierungen und Terminänderungen bitte telefonisch oder per E-Mail an info@masulino.de. Bis 7 Tage vor dem Termin ist eine kostenfreie Stornierung möglich. Bei späterer Absage oder Nichterscheinen behalten wir uns vor, die vereinbarte Leistung ganz oder teilweise in Rechnung zu stellen. Umbuchungen auf einen anderen Termin sind nach Verfügbarkeit möglich und gelten als neue Vereinbarung.

Viele Grüße
Ihr Masulino-Team$cancellation$,
    updated_at = now()
WHERE key = 'cancellation'
  AND subject = 'Stornierung Ihrer Buchung {Buchung}'
  AND body = $old_cancellation$Hallo {Name},

Ihre Buchung {Buchung} ({Paket}) am {Termin} wurde storniert.

Stornierungen und Terminänderungen bitte telefonisch oder per E-Mail an info@masulino.de. Bis 7 Tage vor dem Termin ist eine kostenfreie Stornierung möglich. Bei späterer Absage oder Nichterscheinen behalten wir uns vor, die vereinbarte Leistung ganz oder teilweise in Rechnung zu stellen. Umbuchungen auf einen anderen Termin sind nach Verfügbarkeit möglich und gelten als neue Vereinbarung.

Viele Grüße
Ihr Masulino-Team$old_cancellation$;
