import type { OpeningHours } from "./reservations";

/** Guest-facing cancellation copy for published venue rules and confirmation mail. */
export const venueCancellationPolicy =
  "Stornierungen und Terminänderungen bitte telefonisch oder per E-Mail an info@masulino.de. Bis 7 Tage vor dem Termin ist eine kostenfreie Stornierung möglich. Bei späterer Absage oder Nichterscheinen behalten wir uns vor, die vereinbarte Leistung ganz oder teilweise in Rechnung zu stellen. Umbuchungen auf einen anderen Termin sind nach Verfügbarkeit möglich und gelten als neue Vereinbarung.";

/** Staff booking envelope: Kita mornings on weekdays plus afternoon / weekend public hours. */
export const staffOpeningHoursEnvelope: OpeningHours = {
  mon: { startMinute: 540, endMinute: 1140 },
  tue: { startMinute: 540, endMinute: 1140 },
  wed: { startMinute: 540, endMinute: 1140 },
  thu: { startMinute: 540, endMinute: 1140 },
  fri: { startMinute: 540, endMinute: 1140 },
  sat: { startMinute: 600, endMinute: 1140 },
  sun: { startMinute: 600, endMinute: 1140 },
};

export const publishedVenueRuleDefaults = {
  timezone: "Europe/Berlin",
  bufferBeforeMinutes: 0,
  bufferAfterMinutes: 0,
  slotMinutes: 30,
  horizonDays: 90,
  adultSeating: "required" as const,
  fixture: false,
  businessDecisionsConfirmed: true,
  cancellationPolicy: venueCancellationPolicy,
  openingHours: staffOpeningHoursEnvelope,
};
