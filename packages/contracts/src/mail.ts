import { z } from "zod";
import { venueCancellationPolicy } from "./venue-policy";

export const mailRuleKeys = ["confirmation", "reminder", "rejection", "cancellation"] as const;

export type MailRuleKey = (typeof mailRuleKeys)[number];

export type MailRuleEvent =
  | "reservation.confirmed"
  | "reservation.reminder"
  | "website_request.rejected"
  | "reservation.cancelled";

export type MailRule = {
  key: MailRuleKey;
  label: string;
  event: MailRuleEvent;
  enabled: boolean;
  subject: string;
  text: string;
  scheduleDaysBefore: number | null;
  scheduleMinuteOfDay: number | null;
};

export type ReservationMailPayload = {
  kind: MailRuleKey;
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
  /** Wording copied from the saved rule when the job was queued. */
  templateSubject?: string;
  templateText?: string;
};

/** Guest-facing calendar date: `yyyy-mm-dd` → `dd.mm.yyyy`. */
export function formatGermanDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export type MailDraft = { subject: string; text: string };

export const mailRuleCatalog: Record<
  MailRuleKey,
  {
    label: string;
    event: MailRuleEvent;
    scheduleDaysBefore: number | null;
    scheduleMinuteOfDay: number | null;
  }
> = {
  confirmation: {
    label: "Annahme",
    event: "reservation.confirmed",
    scheduleDaysBefore: null,
    scheduleMinuteOfDay: null,
  },
  reminder: {
    label: "Erinnerung",
    event: "reservation.reminder",
    scheduleDaysBefore: 1,
    scheduleMinuteOfDay: 9 * 60,
  },
  rejection: {
    label: "Ablehnung",
    event: "website_request.rejected",
    scheduleDaysBefore: null,
    scheduleMinuteOfDay: null,
  },
  cancellation: {
    label: "Stornierung",
    event: "reservation.cancelled",
    scheduleDaysBefore: null,
    scheduleMinuteOfDay: null,
  },
};

/** Built-in wording. `{Name}` and the other tokens are filled per booking. */
export const bookingMailTemplates: Record<MailRuleKey, MailDraft> = {
  confirmation: {
    subject: "Bestätigung Ihrer Buchung",
    text: [
      "Hallo {Name},",
      "",
      "wir bestätigen Ihre Buchung.",
      "Paket: {Paket}",
      "Termin: {Termin}",
      "",
      venueCancellationPolicy,
      "",
      "Viele Grüße",
      "Ihr Masulino-Team",
    ].join("\n"),
  },
  reminder: {
    subject: "Erinnerung an Ihre Buchung",
    text: [
      "Hallo {Name},",
      "",
      "kurze Erinnerung an Ihre Buchung ({Paket}) am {Termin}.",
      "",
      venueCancellationPolicy,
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
    subject: "Stornierung Ihrer Buchung",
    text: [
      "Hallo {Name},",
      "",
      "Ihre Buchung ({Paket}) am {Termin} wurde storniert.",
      "",
      venueCancellationPolicy,
      "",
      "Viele Grüße",
      "Ihr Masulino-Team",
    ].join("\n"),
  },
};

const placeholder = /\{(Name|Buchung|Paket|Termin|Datum|Grund)\}/g;

export function fillMailTemplate(template: MailDraft, payload: ReservationMailPayload): { subject: string; text: string } {
  const date = formatGermanDate(payload.localDate);
  const clock = /^\d{2}:\d{2}$/.test(payload.localTime) ? payload.localTime : "";
  const when = clock ? `${date} um ${clock} Uhr` : date;
  const reason = payload.reason?.trim() ?? "";
  const values: Record<string, string> = {
    Name: payload.organizerName,
    Buchung: payload.reference,
    Paket: payload.packageName,
    Termin: when,
    Datum: date,
    Grund: reason,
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

export function defaultMailRule(key: MailRuleKey): MailRule {
  const meta = mailRuleCatalog[key];
  const draft = bookingMailTemplates[key];
  return {
    key,
    label: meta.label,
    event: meta.event,
    enabled: true,
    subject: draft.subject,
    text: draft.text,
    scheduleDaysBefore: meta.scheduleDaysBefore,
    scheduleMinuteOfDay: meta.scheduleMinuteOfDay,
  };
}

export function defaultMailRules(): MailRule[] {
  return mailRuleKeys.map(defaultMailRule);
}

export const mailRuleUpdateSchema = z
  .object({
    key: z.enum(mailRuleKeys),
    enabled: z.boolean(),
    subject: z.string().trim().min(1).max(200),
    text: z.string().trim().min(1).max(8000),
    scheduleDaysBefore: z.number().int().min(0).max(14).nullable(),
    scheduleMinuteOfDay: z.number().int().min(0).max(1439).nullable(),
  })
  .superRefine((value, ctx) => {
    const timed = value.key === "reminder";
    const hasSchedule = value.scheduleDaysBefore !== null && value.scheduleMinuteOfDay !== null;
    const hasAny = value.scheduleDaysBefore !== null || value.scheduleMinuteOfDay !== null;
    if (timed ? !hasSchedule : hasAny) {
      ctx.addIssue({ code: "custom", message: "schedule" });
    }
  });

export type MailRuleUpdate = z.infer<typeof mailRuleUpdateSchema>;

export function formatReservationMail(payload: ReservationMailPayload): { subject: string; text: string } {
  const subject = payload.templateSubject?.trim() ?? "";
  const text = payload.templateText?.trim() ?? "";
  const template = subject && text ? { subject, text } : bookingMailTemplates[payload.kind];
  return fillMailTemplate(template, payload);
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
