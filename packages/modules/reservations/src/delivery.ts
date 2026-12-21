import {
  AppError,
  birthdayPackages,
  formatGermanDate,
  formatReservationMail,
  venueCancellationPolicy,
  windowStart,
  type MailRuleEvent,
  type ReservationMailPayload,
  type WebsiteApplication,
  type WebsiteBooking,
} from "@masulino/contracts";

export { formatGermanDate, formatReservationMail };
export type { ReservationMailPayload };
import { requirePermission, type ActorContext } from "@masulino/core";
import { rows, type Tx } from "@masulino/database";
import { sql } from "drizzle-orm";
import { DateTime } from "luxon";
import {
  ensureMailRules,
  jobTypeFor,
  mailOutboxTypes,
  payloadWithRule,
  readMailRulesForEvent,
  reminderSchedule,
} from "./mail-rules";
import { readSmtpConfig, sendSmtpMail } from "./smtp";
import { issueEditToken } from "./guest-edit";
import { reminderAt } from "./time";

/** Clock in the venue zone. Accepts the Date from node-pg and the string some query paths return. */
export function reservationLocalTime(startsAt: Date | string, timezone: string): string {
  const instant = new Date(startsAt);
  const clock = DateTime.fromJSDate(instant).setZone(timezone);
  return clock.isValid ? clock.toFormat("HH:mm") : "";
}

type DeliveryInput = {
  tenantId: string;
  locationId: string;
  reservationId: string;
  reference: string;
  version: number;
  localDate?: string;
  timezone?: string;
};

type ReservationRow = {
  organizer_email: string;
  organizer_name: string;
  package_name_snapshot: string;
  local_date: string;
  starts_at: Date;
  timezone: string;
  cancellation_policy: string | null;
};

async function loadMailContext(tx: Tx, input: DeliveryInput): Promise<ReservationMailPayload | null> {
  const found = await rows<ReservationRow>(
    tx,
    sql`
      select r.organizer_email, r.organizer_name, r.package_name_snapshot, r.local_date::text as local_date,
             r.starts_at, l.timezone, v.cancellation_policy
      from reservations r
      join locations l on l.tenant_id = r.tenant_id and l.id = r.location_id
      left join venue_rules v on v.id = r.rule_id
      where r.id = ${input.reservationId} and r.tenant_id = ${input.tenantId}
      limit 1
    `,
  );
  const row = found[0];
  if (!row?.organizer_email) return null;
  const timezone = input.timezone || row.timezone || "Europe/Berlin";
  const localDate = input.localDate || row.local_date;
  const localTime = reservationLocalTime(row.starts_at, timezone);
  return {
    kind: "confirmation",
    to: row.organizer_email,
    organizerName: row.organizer_name,
    reference: input.reference,
    localDate,
    localTime,
    packageName: row.package_name_snapshot,
    cancellationPolicy: row.cancellation_policy || venueCancellationPolicy,
    reservationId: input.reservationId,
    version: input.version,
  };
}

async function withGuestLink(
  tx: Tx,
  input: DeliveryInput,
  payload: ReservationMailPayload,
): Promise<ReservationMailPayload> {
  const timezone = input.timezone || "Europe/Berlin";
  const token = await issueEditToken(tx, {
    tenantId: input.tenantId,
    locationId: input.locationId,
    reservationId: input.reservationId,
    localDate: payload.localDate,
    timezone,
  });
  const origin = (process.env.BETTER_AUTH_URL ?? "").replace(/\/$/, "");
  return {
    ...payload,
    guestLink: origin ? `${origin}/?buchung=${token}` : `/?buchung=${token}`,
  };
}

async function enqueueJob(
  tx: Tx,
  args: {
    tenantId: string;
    jobType: string;
    idempotencyKey: string;
    payload: ReservationMailPayload;
    availableAt?: Date;
  },
): Promise<void> {
  const availableAt = args.availableAt?.toISOString() ?? new Date().toISOString();
  const payloadJson = JSON.stringify(args.payload);
  await tx.execute(sql`
    insert into outbox_jobs (
      tenant_id, job_type, payload, status, attempts, max_attempts, available_at, idempotency_key
    ) values (
      ${args.tenantId},
      ${args.jobType},
      ${payloadJson}::jsonb,
      'pending',
      0,
      5,
      ${availableAt}::timestamptz,
      ${args.idempotencyKey}
    )
    on conflict (tenant_id, idempotency_key) do update set
      status = 'pending',
      payload = excluded.payload,
      available_at = excluded.available_at,
      attempts = 0,
      max_attempts = 5,
      last_error = null,
      locked_at = null,
      locked_by = null
  `);
}

function legacyIdempotency(ruleKey: string, fallback: string, systemKey: string): string {
  return ruleKey === systemKey ? fallback : `${fallback}:${ruleKey}`;
}

async function enqueueForEvent(
  tx: Tx,
  args: {
    tenantId: string;
    event: MailRuleEvent;
    systemKey: string;
    idempotencyKey: string;
    payload: ReservationMailPayload;
    localDate?: string;
    timezone?: string;
  },
): Promise<void> {
  const rules = await readMailRulesForEvent(tx, args.tenantId, args.event);
  for (const rule of rules) {
    const next = payloadWithRule(rule, { ...args.payload, kind: rule.key });
    if (!next) continue;
    await enqueueJob(tx, {
      tenantId: args.tenantId,
      jobType: jobTypeFor(rule),
      idempotencyKey: legacyIdempotency(rule.key, args.idempotencyKey, args.systemKey),
      payload: next,
      availableAt:
        rule.event === "reservation.reminder" && args.localDate
          ? reminderAt(args.localDate, args.timezone || "Europe/Berlin", reminderSchedule(rule))
          : undefined,
    });
  }
}

export async function enqueueConfirmationAndReminder(tx: Tx, input: DeliveryInput): Promise<void> {
  const base = await loadMailContext(tx, input);
  if (!base) return;
  await ensureMailRules(tx, input.tenantId);
  const timezone = input.timezone || "Europe/Berlin";
  const localDate = input.localDate || base.localDate;
  const payload = await withGuestLink(tx, { ...input, localDate, timezone }, base);
  await enqueueForEvent(tx, {
    tenantId: input.tenantId,
    event: "reservation.confirmed",
    systemKey: "confirmation",
    idempotencyKey: `reservation.confirmation:${input.reservationId}:v${input.version}`,
    payload,
  });
  await enqueueForEvent(tx, {
    tenantId: input.tenantId,
    event: "reservation.reminder",
    systemKey: "reminder",
    idempotencyKey: `reservation.reminder:${input.reservationId}:v${input.version}`,
    payload,
    localDate,
    timezone,
  });
}

export async function enqueueRejection(
  tx: Tx,
  input: { tenantId: string; requestId: string; payload: ReservationMailPayload },
): Promise<void> {
  await ensureMailRules(tx, input.tenantId);
  await enqueueForEvent(tx, {
    tenantId: input.tenantId,
    event: "website_request.rejected",
    systemKey: "rejection",
    idempotencyKey: `website_request.rejection:${input.requestId}`,
    payload: input.payload,
  });
}

export async function enqueueCancellation(tx: Tx, input: DeliveryInput): Promise<void> {
  const base = await loadMailContext(tx, input);
  if (!base) return;
  await ensureMailRules(tx, input.tenantId);
  await enqueueForEvent(tx, {
    tenantId: input.tenantId,
    event: "reservation.cancelled",
    systemKey: "cancellation",
    idempotencyKey: `reservation.cancellation:${input.reservationId}:v${input.version}:${Date.now()}`,
    payload: base,
  });
}

export async function invalidateQueuedReminders(tx: Tx, reservationId: string): Promise<void> {
  await tx.execute(sql`
    update outbox_jobs
    set status = 'failed', last_error = 'invalidated', locked_at = null
    where status in ('pending', 'claimed')
      and job_type = 'reservation.reminder'
      and payload->>'reservationId' = ${reservationId}
  `);
}

export async function replaceReminder(tx: Tx, input: DeliveryInput): Promise<void> {
  await invalidateQueuedReminders(tx, input.reservationId);
  const base = await loadMailContext(tx, input);
  if (!base) return;
  await ensureMailRules(tx, input.tenantId);
  const timezone = input.timezone || "Europe/Berlin";
  const localDate = input.localDate || base.localDate;
  await enqueueForEvent(tx, {
    tenantId: input.tenantId,
    event: "reservation.reminder",
    systemKey: "reminder",
    idempotencyKey: `reservation.reminder:${input.reservationId}:v${input.version}`,
    payload: base,
    localDate,
    timezone,
  });
}

const GROUP_NAME = "Kita- und Schulbesuch";

function intakeMail(booking: WebsiteBooking): ReservationMailPayload {
  if (booking.buchung === "kita") {
    return {
      kind: "intake",
      to: booking.email,
      organizerName: booking.ansprechpartner,
      reference: "",
      localDate: booking.wunschtermin,
      localTime: windowStart(booking.zeitfenster),
      packageName: GROUP_NAME,
      cancellationPolicy: "",
      reservationId: "",
      version: 1,
    };
  }
  return {
    kind: "intake",
    to: booking.email,
    organizerName: `${booking.vorname} ${booking.nachname}`.trim(),
    reference: "",
    localDate: booking.datum,
    localTime: windowStart(booking.zeitfenster),
    packageName: birthdayPackages.find((item) => item.code === booking.paket)?.name ?? booking.paket,
    cancellationPolicy: "",
    reservationId: "",
    version: 1,
  };
}

export async function enqueueWebsiteRequestReceived(
  tx: Tx,
  input: { tenantId: string; requestId: string; booking: WebsiteBooking },
): Promise<void> {
  await ensureMailRules(tx, input.tenantId);
  await enqueueForEvent(tx, {
    tenantId: input.tenantId,
    event: "website_request.received",
    systemKey: "intake",
    idempotencyKey: `website_request.received:${input.requestId}:intake`,
    payload: intakeMail(input.booking),
  });
}

export async function enqueueApplicationReceived(
  tx: Tx,
  input: { tenantId: string; applicationId: string; application: WebsiteApplication },
): Promise<void> {
  await ensureMailRules(tx, input.tenantId);
  await enqueueForEvent(tx, {
    tenantId: input.tenantId,
    event: "website_application.received",
    systemKey: "application",
    idempotencyKey: `website_application.received:${input.applicationId}:application`,
    payload: {
      kind: "application",
      to: input.application.email,
      organizerName: input.application.name,
      reference: "",
      localDate: "",
      localTime: "",
      packageName: "",
      cancellationPolicy: "",
      reservationId: "",
      version: 1,
      position: input.application.stelle,
    },
  });
}

export async function enqueueRescheduled(tx: Tx, input: DeliveryInput): Promise<void> {
  const base = await loadMailContext(tx, input);
  if (!base) return;
  await ensureMailRules(tx, input.tenantId);
  await enqueueForEvent(tx, {
    tenantId: input.tenantId,
    event: "reservation.rescheduled",
    systemKey: "reschedule",
    idempotencyKey: `reservation.rescheduled:${input.reservationId}:v${input.version}:reschedule`,
    payload: base,
  });
}

function parsePayload(raw: unknown): ReservationMailPayload {
  if (!raw || typeof raw !== "object") throw new Error("Invalid outbox payload");
  const value = raw as Partial<ReservationMailPayload>;
  const reference = value.reference?.trim() ?? "";
  const application = value.kind === "application" || Boolean(value.position);
  if (
    !value.to ||
    !value.kind ||
    !value.organizerName ||
    (!application && (!value.localDate || !value.localTime || !value.packageName)) ||
    (value.kind !== "rejection" && value.kind !== "intake" && value.kind !== "application" && !reference && !value.templateSubject)
  ) {
    throw new Error("Incomplete outbox mail payload");
  }
  return {
    kind: value.kind,
    to: value.to,
    organizerName: value.organizerName,
    reference,
    localDate: value.localDate || "",
    localTime: value.localTime || "",
    packageName: value.packageName || "",
    cancellationPolicy: value.cancellationPolicy || venueCancellationPolicy,
    reservationId: value.reservationId || "",
    version: value.version ?? 1,
    reason: value.reason?.trim() || undefined,
    position: value.position?.trim() || undefined,
    templateSubject: value.templateSubject?.trim() || undefined,
    templateText: value.templateText?.trim() || undefined,
    guestLink: value.guestLink?.trim() || undefined,
  };
}

export async function handleOutboxJob(job: {
  id: string;
  tenant_id: string;
  job_type: string;
  payload: unknown;
  attempts: number;
  max_attempts: number;
}): Promise<void> {
  if (!(mailOutboxTypes as readonly string[]).includes(job.job_type)) {
    return;
  }
  const payload = parsePayload(job.payload);
  const mail = formatReservationMail(payload);
  readSmtpConfig();
  await sendSmtpMail({ to: payload.to, subject: mail.subject, text: mail.text });
}

export type DeliveryRow = {
  id: string;
  kind: string;
  status: string;
  reference: string;
  reservationId: string;
};

export async function listDeliveries(args: {
  actor: ActorContext;
  locationId: string;
  localDate: string;
}): Promise<DeliveryRow[]> {
  requirePermission(args.actor, "reservations.booking.read", args.locationId);
  return [];
}

export async function retryDelivery(_args: {
  actor: ActorContext;
  deliveryId: string;
  correlationId: string;
}): Promise<void> {
  throw new AppError("not_found", "delivery");
}
