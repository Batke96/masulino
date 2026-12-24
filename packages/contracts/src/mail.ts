import { z } from "zod";
import { venueCancellationPolicy } from "./venue-policy";

export const confirmationMailRuleKeys = [
  "confirmation_comfort",
  "confirmation_deluxe",
  "confirmation_kita",
] as const;

export type ConfirmationMailRuleKey = (typeof confirmationMailRuleKeys)[number];

export const mailRuleKeys = [
  "confirmation_comfort",
  "confirmation_deluxe",
  "confirmation_kita",
  "reminder",
  "rejection",
  "cancellation",
] as const;

export type MailRuleKey = (typeof mailRuleKeys)[number];

export const systemMailRuleKeys = [
  "confirmation_comfort",
  "confirmation_deluxe",
  "confirmation_kita",
  "reminder",
  "rejection",
  "cancellation",
  "intake",
  "reschedule",
  "application",
] as const;

export type SystemMailRuleKey = (typeof systemMailRuleKeys)[number];

export const mailRuleEvents = [
  "reservation.confirmed",
  "reservation.reminder",
  "website_request.rejected",
  "reservation.cancelled",
  "website_request.received",
  "reservation.rescheduled",
  "website_application.received",
] as const;

export type MailRuleEvent = (typeof mailRuleEvents)[number];

export type MailPlaceholder = "{Name}" | "{Paket}" | "{Termin}" | "{Datum}" | "{Grund}" | "{Buchung}" | "{Stelle}" | "{Link}";

export type MailRule = {
  key: string;
  label: string;
  event: MailRuleEvent;
  enabled: boolean;
  subject: string;
  text: string;
  scheduleDaysBefore: number | null;
  scheduleMinuteOfDay: number | null;
  system: boolean;
};

export type ReservationMailPayload = {
  kind: string;
  to: string;
  organizerName: string;
  reference: string;
  localDate: string;
  localTime: string;
  packageName: string;
  cancellationPolicy: string;
  reservationId: string;
  version: number;
  /** Public edit link, filled for confirmation and reminder. */
  guestLink?: string;
  /** Staff note included only in a rejection. */
  reason?: string;
  /** Job title for an application mail. */
  position?: string;
  /** Wording copied from the saved rule when the job was queued. */
  templateSubject?: string;
  templateText?: string;
  localEndTime?: string;
  honoreeName?: string;
  honoreeAge?: number | null;
  childrenCount?: number;
  toddlerCount?: number;
  adultCount?: number;
  adultFlatRate?: boolean;
  totalMinor?: number;
  institution?: string;
  institutionKind?: string;
  educators?: number;
  companions?: number;
};

/** Guest-facing calendar date: `yyyy-mm-dd` → `dd.mm.yyyy`. */
export function formatGermanDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export type MailDraft = { subject: string; text: string };

export const mailRuleCatalog: Record<
  SystemMailRuleKey,
  {
    label: string;
    event: MailRuleEvent;
    enabled: boolean;
    scheduleDaysBefore: number | null;
    scheduleMinuteOfDay: number | null;
  }
> = {
  confirmation_comfort: {
    label: "Annahme Comfort",
    event: "reservation.confirmed",
    enabled: true,
    scheduleDaysBefore: null,
    scheduleMinuteOfDay: null,
  },
  confirmation_deluxe: {
    label: "Annahme Deluxe",
    event: "reservation.confirmed",
    enabled: true,
    scheduleDaysBefore: null,
    scheduleMinuteOfDay: null,
  },
  confirmation_kita: {
    label: "Annahme Kita",
    event: "reservation.confirmed",
    enabled: true,
    scheduleDaysBefore: null,
    scheduleMinuteOfDay: null,
  },
  reminder: {
    label: "Erinnerung",
    event: "reservation.reminder",
    enabled: true,
    scheduleDaysBefore: 1,
    scheduleMinuteOfDay: 9 * 60,
  },
  rejection: {
    label: "Ablehnung",
    event: "website_request.rejected",
    enabled: true,
    scheduleDaysBefore: null,
    scheduleMinuteOfDay: null,
  },
  cancellation: {
    label: "Stornierung",
    event: "reservation.cancelled",
    enabled: true,
    scheduleDaysBefore: null,
    scheduleMinuteOfDay: null,
  },
  intake: {
    label: "Eingang",
    event: "website_request.received",
    enabled: false,
    scheduleDaysBefore: null,
    scheduleMinuteOfDay: null,
  },
  reschedule: {
    label: "Verschiebung",
    event: "reservation.rescheduled",
    enabled: false,
    scheduleDaysBefore: null,
    scheduleMinuteOfDay: null,
  },
  application: {
    label: "Bewerbung",
    event: "website_application.received",
    enabled: false,
    scheduleDaysBefore: null,
    scheduleMinuteOfDay: null,
  },
};

export const mailEventCatalog: Record<MailRuleEvent, { label: string; when: string }> = {
  "reservation.confirmed": {
    label: "Annahme",
    when: "Beim Annehmen einer Anfrage und beim Bestätigen einer Buchung.",
  },
  "reservation.reminder": {
    label: "Erinnerung",
    when: "Vor dem Termin, zur gespeicherten Uhrzeit.",
  },
  "website_request.rejected": {
    label: "Ablehnung",
    when: "Beim Ablehnen einer Anfrage. Ein erfasster Grund steht in der Mail.",
  },
  "reservation.cancelled": {
    label: "Stornierung",
    when: "Beim Entfernen einer bestätigten Buchung.",
  },
  "website_request.received": {
    label: "Eingang",
    when: "Wenn eine Website-Anfrage eingeht.",
  },
  "reservation.rescheduled": {
    label: "Verschiebung",
    when: "Wenn ein Termin verschoben wird.",
  },
  "website_application.received": {
    label: "Bewerbung",
    when: "Wenn eine Bewerbung eingeht.",
  },
};

const bookingPlaceholders: MailPlaceholder[] = ["{Name}", "{Paket}", "{Termin}", "{Datum}", "{Grund}", "{Buchung}", "{Link}"];
const applicationPlaceholders: MailPlaceholder[] = ["{Name}", "{Stelle}"];

export function placeholdersForEvent(event: MailRuleEvent): MailPlaceholder[] {
  return event === "website_application.received" ? applicationPlaceholders : bookingPlaceholders;
}

export function isSystemMailRule(key: string): key is SystemMailRuleKey {
  return (systemMailRuleKeys as readonly string[]).includes(key);
}

export function isConfirmationMailRule(key: string): boolean {
  return key === "confirmation" || (confirmationMailRuleKeys as readonly string[]).includes(key);
}

/** Picks the Annahme that belongs to the booked package. */
export function confirmationRuleKey(packageName: string): ConfirmationMailRuleKey {
  const name = packageName.toLowerCase();
  if (name.includes("comfort")) return "confirmation_comfort";
  if (name.includes("kita") || name.includes("schul")) return "confirmation_kita";
  return "confirmation_deluxe";
}

export function isOriginalMailRule(key: string): key is MailRuleKey {
  return (mailRuleKeys as readonly string[]).includes(key);
}

const confirmationDraft: MailDraft = {
  subject: "Bestätigung Ihrer Buchung",
  text: [
    "Hallo {Name},",
    "",
    "wir bestätigen Ihre Buchung.",
    "Paket: {Paket}",
    "Termin: {Termin}",
    "",
    "Buchung ändern: {Link}",
    "",
    venueCancellationPolicy,
    "",
    "Viele Grüße",
    "Ihr Masulino-Team",
  ].join("\n"),
};

/** Built-in wording. `{Name}` and the other tokens are filled per booking. */
export const bookingMailTemplates: Record<SystemMailRuleKey, MailDraft> = {
  confirmation_comfort: confirmationDraft,
  confirmation_deluxe: confirmationDraft,
  confirmation_kita: confirmationDraft,
  reminder: {
    subject: "Erinnerung an Ihre Buchung",
    text: [
      "Hallo {Name},",
      "",
      "kurze Erinnerung an Ihre Buchung ({Paket}) am {Termin}.",
      "",
      "Buchung ändern: {Link}",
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
  intake: {
    subject: "Ihre Anfrage ist eingegangen",
    text: [
      "Hallo {Name},",
      "",
      "wir haben Ihre Anfrage für den {Termin} ({Paket}) erhalten.",
      "",
      "Viele Grüße",
      "Ihr Masulino-Team",
    ].join("\n"),
  },
  reschedule: {
    subject: "Ihr Termin wurde verschoben",
    text: [
      "Hallo {Name},",
      "",
      "Ihre Buchung ({Paket}) ist jetzt am {Termin}.",
      "",
      venueCancellationPolicy,
      "",
      "Viele Grüße",
      "Ihr Masulino-Team",
    ].join("\n"),
  },
  application: {
    subject: "Ihre Bewerbung ist eingegangen",
    text: [
      "Hallo {Name},",
      "",
      "wir haben Ihre Bewerbung als {Stelle} erhalten.",
      "",
      "Viele Grüße",
      "Ihr Masulino-Team",
    ].join("\n"),
  },
};

const placeholder = /\{(Name|Buchung|Paket|Termin|Datum|Grund|Stelle|Link)\}/g;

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
    Stelle: payload.position?.trim() ?? "",
    Link: payload.guestLink?.trim() ?? "",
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
  if (!payload.guestLink?.trim()) {
    text = text
      .split("\n")
      .filter((line) => line.trim() !== "Buchung ändern:")
      .join("\n")
      .replace(/\n{3,}/g, "\n\n");
  }
  return { subject: fill(template.subject).trim(), text: text.trim() };
}

export function defaultMailRule(key: SystemMailRuleKey): MailRule {
  const meta = mailRuleCatalog[key];
  const draft = bookingMailTemplates[key];
  return {
    key,
    label: meta.label,
    event: meta.event,
    enabled: meta.enabled,
    subject: draft.subject,
    text: draft.text,
    scheduleDaysBefore: meta.scheduleDaysBefore,
    scheduleMinuteOfDay: meta.scheduleMinuteOfDay,
    system: true,
  };
}

export function defaultMailRules(): MailRule[] {
  return systemMailRuleKeys.map(defaultMailRule);
}

function scheduleRefine(
  value: { event?: MailRuleEvent; key?: string; scheduleDaysBefore: number | null; scheduleMinuteOfDay: number | null },
  ctx: z.RefinementCtx,
) {
  const timed = value.event === "reservation.reminder" || value.key === "reminder";
  const hasSchedule = value.scheduleDaysBefore !== null && value.scheduleMinuteOfDay !== null;
  const hasAny = value.scheduleDaysBefore !== null || value.scheduleMinuteOfDay !== null;
  if (timed ? !hasSchedule : hasAny) {
    ctx.addIssue({ code: "custom", message: "schedule" });
  }
}

export const mailRuleUpdateSchema = z
  .object({
    key: z.string().trim().min(1).max(80),
    enabled: z.boolean(),
    subject: z.string().trim().min(1).max(200),
    text: z.string().trim().min(1).max(8000),
    scheduleDaysBefore: z.number().int().min(0).max(14).nullable(),
    scheduleMinuteOfDay: z.number().int().min(0).max(1439).nullable(),
  });

export type MailRuleUpdate = z.infer<typeof mailRuleUpdateSchema>;

export const mailRuleCreateSchema = z
  .object({
    label: z.string().trim().min(1).max(80),
    event: z.enum(mailRuleEvents),
    enabled: z.boolean().optional().default(false),
    subject: z.string().trim().min(1).max(200),
    text: z.string().trim().min(1).max(8000),
    scheduleDaysBefore: z.number().int().min(0).max(14).nullable().optional().default(null),
    scheduleMinuteOfDay: z.number().int().min(0).max(1439).nullable().optional().default(null),
  })
  .superRefine((value, ctx) => {
    const reminder = value.event === "reservation.reminder";
    const days = reminder ? (value.scheduleDaysBefore ?? 1) : value.scheduleDaysBefore;
    const minute = reminder ? (value.scheduleMinuteOfDay ?? 9 * 60) : value.scheduleMinuteOfDay;
    scheduleRefine({ event: value.event, scheduleDaysBefore: days, scheduleMinuteOfDay: minute }, ctx);
  });

export type MailRuleCreate = z.infer<typeof mailRuleCreateSchema>;

export const mailRuleRemoveSchema = z.object({
  key: z.string().trim().min(1).max(80),
});

export function formatReservationMail(payload: ReservationMailPayload): { subject: string; text: string } {
  const subject = payload.templateSubject?.trim() ?? "";
  const text = payload.templateText?.trim() ?? "";
  const fallback = isSystemMailRule(payload.kind)
    ? bookingMailTemplates[payload.kind]
    : payload.kind === "confirmation"
      ? confirmationDraft
      : { subject: "", text: "" };
  const template = subject && text ? { subject, text } : fallback;
  return fillMailTemplate(template, payload);
}

/** Example the settings screen shows. The sender fills the same fields from the booking. */
export const bookingMailExample: ReservationMailPayload = {
  kind: "confirmation_deluxe",
  to: "gast@example.test",
  organizerName: "Anna Beispiel",
  reference: "MS-BEISPIEL",
  localDate: "2026-12-09",
  localTime: "14:30",
  packageName: "Geburtstag Deluxe",
  cancellationPolicy: venueCancellationPolicy,
  reservationId: "",
  version: 1,
  reason: "Kein Tisch frei.",
  position: "Service, Kasse & Spielbereich",
  localEndTime: "17:30",
  honoreeName: "Mia",
  honoreeAge: 7,
  childrenCount: 10,
  toddlerCount: 1,
  adultCount: 8,
  adultFlatRate: true,
  totalMinor: 23800,
};

export function bookingMailExampleFor(kind: string): ReservationMailPayload {
  if (kind === "confirmation_comfort") {
    return {
      ...bookingMailExample,
      kind,
      packageName: "Geburtstag Comfort",
      adultFlatRate: false,
      totalMinor: 14800,
    };
  }
  if (kind === "confirmation_kita") {
    return {
      ...bookingMailExample,
      kind,
      organizerName: "Anna Beispiel",
      localTime: "09:00",
      localEndTime: "13:00",
      packageName: "Kita- und Schulbesuch",
      honoreeName: "",
      honoreeAge: null,
      childrenCount: 18,
      toddlerCount: 0,
      adultCount: 4,
      adultFlatRate: false,
      totalMinor: 21420,
      institution: "Kita Beispiel",
      institutionKind: "Kita",
      educators: 3,
      companions: 1,
    };
  }
  return { ...bookingMailExample, kind };
}
