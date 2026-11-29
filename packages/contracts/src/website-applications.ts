import { z } from "zod";
import { websiteHoneypotTripped } from "./website-bookings";

export const jobRoles = [
  "Reinigungskraft",
  "Service, Kasse & Spielbereich",
  "Beides kommt infrage",
] as const;

export const jobEmployment = ["Minijob", "Teilzeit", "Beides kommt infrage"] as const;

export const jobDays = [
  "Montag",
  "Dienstag",
  "Mittwoch",
  "Donnerstag",
  "Freitag",
  "Samstag",
  "Sonntag",
] as const;

export const jobHours = [
  "1–5 Stunden",
  "6–10 Stunden",
  "11–15 Stunden",
  "16–20 Stunden",
  "21–30 Stunden",
  "Ich bin flexibel",
] as const;

export const jobStarts = ["Ab sofort", "Innerhalb von 2 Wochen", "Zu einem späteren Zeitpunkt"] as const;

export const jobExperience = [
  "Service / Gastronomie",
  "Kasse / Verkauf",
  "Reinigung",
  "Andere Erfahrung mit Kundenkontakt",
  "Noch keine Berufserfahrung",
] as const;

const JOB_LATER_START = "Zu einem späteren Zeitpunkt";
const JOB_NO_EXPERIENCE = "Noch keine Berufserfahrung";

const phone = z.string().regex(/^[0-9 +()/-]{3,40}$/);
const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const reservationEmail = z.email();
const ageValue = z
  .union([z.string().regex(/^(?:1[4-9]|[2-9]\d)$/), z.number().int().min(14).max(99)])
  .transform((value) => String(value));

export const websiteApplicationSchema = z
  .strictObject({
    kind: z.literal("bewerbung"),
    name: z.string().min(1).max(160),
    telefon: phone,
    email: z
      .string()
      .min(1)
      .max(254)
      .refine((value) => !/\s/.test(value) && reservationEmail.safeParse(value).success),
    alter: ageValue,
    stelle: z.enum(jobRoles),
    beschaeftigung: z.enum(jobEmployment),
    tage: z.array(z.enum(jobDays)).min(1),
    uhrzeiten: z.string().min(1).max(500),
    stunden: z.enum(jobHours),
    start: z.enum(jobStarts),
    startdatum: z.union([calendarDate, z.literal("")]).optional().default(""),
    erfahrung: z.array(z.enum(jobExperience)).optional().default([]),
    nachricht: z.string().max(2000).optional().default(""),
    datenschutz: z.literal("on"),
    website: z.literal(""),
  })
  .superRefine((value, ctx) => {
    if (value.start === JOB_LATER_START) {
      if (!value.startdatum || !calendarDate.safeParse(value.startdatum).success) {
        ctx.addIssue({ code: "custom", message: "startdatum", path: ["startdatum"] });
      }
    } else if (value.startdatum) {
      ctx.addIssue({ code: "custom", message: "startdatum", path: ["startdatum"] });
    }
    if (value.erfahrung.includes(JOB_NO_EXPERIENCE) && value.erfahrung.length > 1) {
      ctx.addIssue({ code: "custom", message: "erfahrung", path: ["erfahrung"] });
    }
  });

export type WebsiteApplication = z.infer<typeof websiteApplicationSchema>;

export function parseWebsiteApplication(
  payload: unknown,
): { ok: true; kind: "honeypot" } | { ok: true; kind: "application"; application: WebsiteApplication } | { ok: false } {
  if (websiteHoneypotTripped(payload)) return { ok: true, kind: "honeypot" };
  const parsed = websiteApplicationSchema.safeParse(payload);
  if (!parsed.success) return { ok: false };
  return { ok: true, kind: "application", application: parsed.data };
}
