import { AppError, venueCancellationPolicy } from "@masulino/contracts";
import { requirePermission, type ActorContext } from "@masulino/core";
import { rows, type Tx } from "@masulino/database";
import { sql } from "drizzle-orm";
import { DateTime } from "luxon";
import { readSmtpConfig, sendSmtpMail } from "./smtp";
import { reminderAt } from "./time";

type DeliveryInput = {
  tenantId: string;
  locationId: string;
  reservationId: string;
  reference: string;
  version: number;
  localDate?: string;
  timezone?: string;
};

export type ReservationMailPayload = {
  kind: "confirmation" | "reminder" | "cancellation";
  to: string;
  organizerName: string;
  reference: string;
  localDate: string;
  localTime: string;
  packageName: string;
  cancellationPolicy: string;
  reservationId: string;
  version: number;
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
  const localTime = DateTime.fromJSDate(row.starts_at, { zone: "utc" }).setZone(timezone).toFormat("HH:mm");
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

export async function enqueueConfirmationAndReminder(tx: Tx, input: DeliveryInput): Promise<void> {
  const base = await loadMailContext(tx, input);
  if (!base) return;
  await enqueueJob(tx, {
    tenantId: input.tenantId,
    jobType: "reservation.confirmation",
    idempotencyKey: `reservation.confirmation:${input.reservationId}:v${input.version}`,
    payload: { ...base, kind: "confirmation" },
  });
  const timezone = input.timezone || "Europe/Berlin";
  const localDate = input.localDate || base.localDate;
  await enqueueJob(tx, {
    tenantId: input.tenantId,
    jobType: "reservation.reminder",
    idempotencyKey: `reservation.reminder:${input.reservationId}:v${input.version}`,
    payload: { ...base, kind: "reminder" },
    availableAt: reminderAt(localDate, timezone),
  });
}

export async function enqueueCancellation(tx: Tx, input: DeliveryInput): Promise<void> {
  const base = await loadMailContext(tx, input);
  if (!base) return;
  await enqueueJob(tx, {
    tenantId: input.tenantId,
    jobType: "reservation.cancellation",
    idempotencyKey: `reservation.cancellation:${input.reservationId}:v${input.version}:${Date.now()}`,
    payload: { ...base, kind: "cancellation" },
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
  const timezone = input.timezone || "Europe/Berlin";
  const localDate = input.localDate || base.localDate;
  await enqueueJob(tx, {
    tenantId: input.tenantId,
    jobType: "reservation.reminder",
    idempotencyKey: `reservation.reminder:${input.reservationId}:v${input.version}`,
    payload: { ...base, kind: "reminder" },
    availableAt: reminderAt(localDate, timezone),
  });
}

/** Guest-facing calendar date: `yyyy-mm-dd` → `dd.mm.yyyy`. */
export function formatGermanDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export function formatReservationMail(payload: ReservationMailPayload): { subject: string; text: string } {
  const when = `${formatGermanDate(payload.localDate)} um ${payload.localTime} Uhr`;
  if (payload.kind === "cancellation") {
    return {
      subject: `Stornierung Ihrer Buchung ${payload.reference}`,
      text: [
        `Hallo ${payload.organizerName},`,
        "",
        `Ihre Buchung ${payload.reference} (${payload.packageName}) am ${when} wurde storniert.`,
        "",
        payload.cancellationPolicy,
        "",
        "Viele Grüße",
        "Ihr Masulino-Team",
      ].join("\n"),
    };
  }
  if (payload.kind === "reminder") {
    return {
      subject: `Erinnerung: Buchung ${payload.reference} morgen`,
      text: [
        `Hallo ${payload.organizerName},`,
        "",
        `kurze Erinnerung an Ihre Buchung ${payload.reference} (${payload.packageName}) am ${when}.`,
        "",
        payload.cancellationPolicy,
        "",
        "Viele Grüße",
        "Ihr Masulino-Team",
      ].join("\n"),
    };
  }
  return {
    subject: `Bestätigung Ihrer Buchung ${payload.reference}`,
    text: [
      `Hallo ${payload.organizerName},`,
      "",
      `wir bestätigen Ihre Buchung ${payload.reference}.`,
      `Paket: ${payload.packageName}`,
      `Termin: ${when}`,
      "",
      payload.cancellationPolicy,
      "",
      "Viele Grüße",
      "Ihr Masulino-Team",
    ].join("\n"),
  };
}

function parsePayload(raw: unknown): ReservationMailPayload {
  if (!raw || typeof raw !== "object") throw new Error("Invalid outbox payload");
  const value = raw as Partial<ReservationMailPayload>;
  if (
    !value.to ||
    !value.reference ||
    !value.kind ||
    !value.organizerName ||
    !value.localDate ||
    !value.localTime ||
    !value.packageName
  ) {
    throw new Error("Incomplete outbox mail payload");
  }
  return {
    kind: value.kind,
    to: value.to,
    organizerName: value.organizerName,
    reference: value.reference,
    localDate: value.localDate,
    localTime: value.localTime,
    packageName: value.packageName,
    cancellationPolicy: value.cancellationPolicy || venueCancellationPolicy,
    reservationId: value.reservationId || "",
    version: value.version ?? 1,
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
    job.job_type !== "reservation.cancellation"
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
