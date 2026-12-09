import { venueCancellationPolicy } from "./venue-policy";

export type ReservationMailPayload = {
  kind: "confirmation" | "reminder" | "cancellation" | "rejection";
  to: string;
  organizerName: string;
  reference: string;
  localDate: string;
  localTime: string;
  packageName: string;
  cancellationPolicy: string;
  reservationId: string;
  version: number;
  /** Staff note included only in a rejection. */
  reason?: string;
};

/** Guest-facing calendar date: `yyyy-mm-dd` → `dd.mm.yyyy`. */
export function formatGermanDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export type MailDraft = { subject: string; text: string };

/** Built-in wording. `{Name}` and the other tokens are filled per booking. */
export const bookingMailTemplates: Record<ReservationMailPayload["kind"], MailDraft> = {
  confirmation: {
    subject: "Bestätigung Ihrer Buchung {Buchung}",
    text: [
      "Hallo {Name},",
      "",
      "wir bestätigen Ihre Buchung {Buchung}.",
      "Paket: {Paket}",
      "Termin: {Termin}",
      "",
      "{Hinweis}",
      "",
      "Viele Grüße",
      "Ihr Masulino-Team",
    ].join("\n"),
  },
  reminder: {
    subject: "Erinnerung: Buchung {Buchung} morgen",
    text: [
      "Hallo {Name},",
      "",
      "kurze Erinnerung an Ihre Buchung {Buchung} ({Paket}) am {Termin}.",
      "",
      "{Hinweis}",
      "",
      "Viele Grüße",
      "Ihr Masulino-Team",
    ].join("\n"),
  },
  rejection: {
    subject: "Ihre Anfrage für den {Datum}",
    text: [
      "Hallo {Name},",
      "",
      "wir können Ihre Anfrage für den {Termin} ({Paket}) leider nicht annehmen.",
      "",
      "Grund: {Grund}",
      "",
      "Wenn Sie einen anderen Termin wünschen, senden Sie uns gern eine neue Anfrage.",
      "",
      "Viele Grüße",
      "Ihr Masulino-Team",
    ].join("\n"),
  },
  cancellation: {
    subject: "Stornierung Ihrer Buchung {Buchung}",
    text: [
      "Hallo {Name},",
      "",
      "Ihre Buchung {Buchung} ({Paket}) am {Termin} wurde storniert.",
      "",
      "{Hinweis}",
      "",
      "Viele Grüße",
      "Ihr Masulino-Team",
    ].join("\n"),
  },
};

const placeholder = /\{(Name|Buchung|Paket|Termin|Datum|Grund|Hinweis)\}/g;

export function fillMailTemplate(template: MailDraft, payload: ReservationMailPayload): { subject: string; text: string } {
  const when = `${formatGermanDate(payload.localDate)} um ${payload.localTime} Uhr`;
  const reason = payload.reason?.trim() ?? "";
  const values: Record<string, string> = {
    Name: payload.organizerName,
    Buchung: payload.reference,
    Paket: payload.packageName,
    Termin: when,
    Datum: formatGermanDate(payload.localDate),
    Grund: reason,
    Hinweis: payload.cancellationPolicy,
  };
  const fill = (value: string) => value.replace(placeholder, (token, key: string) => values[key] ?? token);
  let text = fill(template.text);
  if (!reason) {
    text = text
      .split("\n")
      .filter((line) => line.trim() !== "Grund:")
      .join("\n")
      .replace(/\n{3,}/g, "\n\n");
  }
  return { subject: fill(template.subject).trim(), text: text.trim() };
}

export function formatReservationMail(payload: ReservationMailPayload): { subject: string; text: string } {
  return fillMailTemplate(bookingMailTemplates[payload.kind], payload);
}

/** Example the settings screen shows. The sender fills the same fields from the booking. */
export const bookingMailExample: ReservationMailPayload = {
  kind: "confirmation",
  to: "gast@example.test",
  organizerName: "Anna Beispiel",
  reference: "MS-BEISPIEL",
  localDate: "2026-12-09",
  localTime: "14:30",
  packageName: "Deluxe",
  cancellationPolicy: venueCancellationPolicy,
  reservationId: "",
  version: 1,
  reason: "Kein Tisch frei.",
};
