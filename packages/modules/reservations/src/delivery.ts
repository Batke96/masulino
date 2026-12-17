import {
  AppError,
  formatGermanDate,
  formatReservationMail,
  venueCancellationPolicy,
  type MailRuleKey,
  type ReservationMailPayload,
} from "@masulino/contracts";

export { formatGermanDate, formatReservationMail };
export type { ReservationMailPayload };
import { requirePermission, type ActorContext } from "@masulino/core";
import { rows, type Tx } from "@masulino/database";
import { sql } from "drizzle-orm";
import { DateTime } from "luxon";
import { ensureMailRules, mailJobType, payloadWithRule, readMailRule, reminderSchedule } from "./mail-rules";
import { readSmtpConfig, sendSmtpMail } from "./smtp";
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

async function enqueueFromRule(
  tx: Tx,
  args: {
    tenantId: string;
    kind: MailRuleKey;
    idempotencyKey: string;
    payload: ReservationMailPayload;
    localDate?: string;
    timezone?: string;
  },
): Promise<void> {
  const rule = await readMailRule(tx, args.tenantId, args.kind);
  const next = payloadWithRule(rule, { ...args.payload, kind: args.kind });
  if (!next) return;
  await enqueueJob(tx, {
    tenantId: args.tenantId,
    jobType: mailJobType[args.kind],
    idempotencyKey: args.idempotencyKey,
    payload: next,
    availableAt:
      args.kind === "reminder" && args.localDate
        ? reminderAt(args.localDate, args.timezone || "Europe/Berlin", reminderSchedule(rule))
        : undefined,
  });
}

export async function enqueueConfirmationAndReminder(tx: Tx, input: DeliveryInput): Promise<void> {
  const base = await loadMailContext(tx, input);
  if (!base) return;
  await ensureMailRules(tx, input.tenantId);
  const timezone = input.timezone || "Europe/Berlin";
  const localDate = input.localDate || base.localDate;
  await enqueueFromRule(tx, {
    tenantId: input.tenantId,
    kind: "confirmation",
    idempotencyKey: `reservation.confirmation:${input.reservationId}:v${input.version}`,
    payload: base,
  });
  await enqueueFromRule(tx, {
    tenantId: input.tenantId,
    kind: "reminder",
    idempotencyKey: `reservation.reminder:${input.reservationId}:v${input.version}`,
    payload: base,
    localDate,
    timezone,
  });
}

export async function enqueueRejection(
  tx: Tx,
  input: { tenantId: string; requestId: string; payload: ReservationMailPayload },
): Promise<void> {
  await ensureMailRules(tx, input.tenantId);
  await enqueueFromRule(tx, {
    tenantId: input.tenantId,
    kind: "rejection",
    idempotencyKey: `website_request.rejection:${input.requestId}`,
    payload: input.payload,
  });
}

export async function enqueueCancellation(tx: Tx, input: DeliveryInput): Promise<void> {
  const base = await loadMailContext(tx, input);
  if (!base) return;
  await ensureMailRules(tx, input.tenantId);
  await enqueueFromRule(tx, {
    tenantId: input.tenantId,
    kind: "cancellation",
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
  await enqueueFromRule(tx, {
    tenantId: input.tenantId,
    kind: "reminder",
    idempotencyKey: `reservation.reminder:${input.reservationId}:v${input.version}`,
    payload: base,
    localDate,
    timezone,
  });
}

function parsePayload(raw: unknown): ReservationMailPayload {
  if (!raw || typeof raw !== "object") throw new Error("Invalid outbox payload");
  const value = raw as Partial<ReservationMailPayload>;
  const reference = value.reference?.trim() ?? "";
  if (
    !value.to ||
    !value.kind ||
    !value.organizerName ||
    !value.localDate ||
    !value.localTime ||
    !value.packageName ||
    (value.kind !== "rejection" && !reference)
  ) {
    throw new Error("Incomplete outbox mail payload");
  }
  return {
    kind: value.kind,
    to: value.to,
    organizerName: value.organizerName,
    reference,
    localDate: value.localDate,
    localTime: value.localTime,
    packageName: value.packageName,
    cancellationPolicy: value.cancellationPolicy || venueCancellationPolicy,
    reservationId: value.reservationId || "",
    version: value.version ?? 1,
    reason: value.reason?.trim() || undefined,
    templateSubject: value.templateSubject?.trim() || undefined,
    templateText: value.templateText?.trim() || undefined,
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
  if (
    job.job_type !== "reservation.confirmation" &&
    job.job_type !== "reservation.reminder" &&
    job.job_type !== "reservation.cancellation" &&
    job.job_type !== "website_request.rejection"
  ) {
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
