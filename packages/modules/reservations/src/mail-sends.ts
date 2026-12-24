import {
  AppError,
  formatReservationMail,
  isSystemMailRule,
  mailRuleCatalog,
  type ReservationMailPayload,
} from "@masulino/contracts";
import { requirePermission, type ActorContext } from "@masulino/core";
import { assertUuid, rows, withTenant, withWorker, type Tx } from "@masulino/database";
import { sql } from "drizzle-orm";
import { parseReservationMailPayload } from "./delivery";
import { renderSystemMail } from "./designed-mail";
import { mailOutboxTypes } from "./mail-rules";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type MailSendBadge = {
  id: string;
  kind: string;
  label: string;
  sentAt: string;
};

export type MailSendPreview = {
  id: string;
  label: string;
  to: string;
  subject: string;
  text: string;
  html: string | null;
  sentAt: string;
};

type MailSendRow = {
  id: string;
  kind: string;
  reservation_id: string | null;
  request_id: string | null;
  recipient: string;
  payload: unknown;
  sent_at: Date | string;
};

export function requestIdFromIdempotencyKey(key: string): string | null {
  const match = /^website_request\.(?:rejection|received):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(
    key,
  );
  return match?.[1] ?? null;
}

export function mailSendLabel(kind: string): string {
  if (isSystemMailRule(kind)) return mailRuleCatalog[kind].label;
  if (kind === "confirmation") return "Annahme";
  return kind.trim() || "Mail";
}

function stamp(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString();
}

function asPayload(value: unknown): unknown {
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return null;
    }
  }
  return value;
}

function badge(row: MailSendRow): MailSendBadge {
  return {
    id: row.id,
    kind: row.kind,
    label: mailSendLabel(row.kind),
    sentAt: stamp(row.sent_at),
  };
}

function reservationUuid(value: string): string | null {
  return UUID.test(value) ? value : null;
}

export function reconstructMailSend(payload: ReservationMailPayload): {
  subject: string;
  text: string;
  html: string | null;
} {
  const designed = renderSystemMail(payload, "preview");
  const formatted = formatReservationMail(payload);
  return {
    subject: designed?.subject ?? formatted.subject,
    text: designed?.text ?? formatted.text,
    html: designed?.html ?? null,
  };
}

export async function recordMailSend(job: {
  id: string;
  tenant_id: string;
  job_type: string;
  payload: unknown;
  idempotency_key?: string;
}): Promise<void> {
  if (!(mailOutboxTypes as readonly string[]).includes(job.job_type)) return;
  if (!UUID.test(job.id) || !UUID.test(job.tenant_id)) return;
  const payload = parseReservationMailPayload(job.payload);
  const mail = formatReservationMail(payload);
  const reservationId = reservationUuid(payload.reservationId);
  const requestId = job.idempotency_key ? requestIdFromIdempotencyKey(job.idempotency_key) : null;
  const payloadJson = JSON.stringify(payload);
  await withWorker(async (tx) => {
    await tx.execute(sql`
      insert into mail_sends (
        tenant_id, outbox_job_id, job_type, kind, recipient, reservation_id, request_id,
        reference, subject, payload, sent_at
      ) values (
        ${job.tenant_id},
        ${job.id},
        ${job.job_type},
        ${payload.kind},
        ${payload.to},
        ${reservationId},
        ${requestId},
        ${payload.reference},
        ${mail.subject},
        ${payloadJson}::jsonb,
        now()
      )
      on conflict (tenant_id, outbox_job_id) do nothing
    `);
  });
}

async function loadBadges(
  tx: Tx,
  reservationIds: string[],
  requestIds: string[],
): Promise<MailSendRow[]> {
  if (reservationIds.length === 0 && requestIds.length === 0) return [];
  const reservationFilter =
    reservationIds.length > 0
      ? sql`reservation_id in (${sql.join(
          reservationIds.map((id) => sql`${id}`),
          sql`, `,
        )})`
      : sql`false`;
  const requestFilter =
    requestIds.length > 0
      ? sql`request_id in (${sql.join(
          requestIds.map((id) => sql`${id}`),
          sql`, `,
        )})`
      : sql`false`;
  return rows<MailSendRow>(
    tx,
    sql`
      select id, kind, reservation_id, request_id, recipient, payload, sent_at
      from mail_sends
      where ${reservationFilter} or ${requestFilter}
      order by sent_at, id
    `,
  );
}

export async function mailSendsByReservation(args: {
  actor: ActorContext;
  locationId: string;
  reservationIds: string[];
}): Promise<Map<string, MailSendBadge[]>> {
  requirePermission(args.actor, "reservations.booking.read", args.locationId);
  const ids = [...new Set(args.reservationIds.filter((id) => UUID.test(id)))];
  const grouped = new Map<string, MailSendBadge[]>();
  if (ids.length === 0) return grouped;
  const found = await withTenant(args.actor.tenantId, (tx) => loadBadges(tx, ids, []));
  for (const row of found) {
    if (!row.reservation_id) continue;
    const list = grouped.get(row.reservation_id) ?? [];
    list.push(badge(row));
    grouped.set(row.reservation_id, list);
  }
  return grouped;
}

export async function mailSendsForRequests(args: {
  actor: ActorContext;
  locationId: string;
  requests: Array<{ id: string; reservationId: string | null }>;
}): Promise<Map<string, MailSendBadge[]>> {
  requirePermission(args.actor, "reservations.booking.read", args.locationId);
  const requestIds = [...new Set(args.requests.map((row) => row.id).filter((id) => UUID.test(id)))];
  const reservationIds = [
    ...new Set(args.requests.map((row) => row.reservationId).filter((id): id is string => Boolean(id && UUID.test(id)))),
  ];
  const grouped = new Map<string, MailSendBadge[]>();
  for (const request of args.requests) grouped.set(request.id, []);
  if (requestIds.length === 0 && reservationIds.length === 0) return grouped;
  const found = await withTenant(args.actor.tenantId, (tx) => loadBadges(tx, reservationIds, requestIds));
  const byReservation = new Map<string, MailSendBadge[]>();
  const byRequest = new Map<string, MailSendBadge[]>();
  for (const row of found) {
    const item = badge(row);
    if (row.request_id) {
      const list = byRequest.get(row.request_id) ?? [];
      list.push(item);
      byRequest.set(row.request_id, list);
    }
    if (row.reservation_id) {
      const list = byReservation.get(row.reservation_id) ?? [];
      list.push(item);
      byReservation.set(row.reservation_id, list);
    }
  }
  for (const request of args.requests) {
    const seen = new Set<string>();
    const merged: MailSendBadge[] = [];
    for (const item of [...(byRequest.get(request.id) ?? []), ...(request.reservationId ? byReservation.get(request.reservationId) ?? [] : [])]) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
    grouped.set(request.id, merged);
  }
  return grouped;
}

export async function readMailSendPreview(args: {
  actor: ActorContext;
  locationId: string;
  id: string;
}): Promise<MailSendPreview> {
  requirePermission(args.actor, "reservations.booking.read", args.locationId);
  assertUuid(args.id, "mail send");
  return withTenant(args.actor.tenantId, async (tx) => {
    const found = await rows<MailSendRow>(
      tx,
      sql`
        select id, kind, reservation_id, request_id, recipient, payload, sent_at
        from mail_sends
        where id = ${args.id}
      `,
    );
    const row = found[0];
    if (!row) throw new AppError("not_found", "mail_send");
    const payload = parseReservationMailPayload(asPayload(row.payload));
    const mail = reconstructMailSend(payload);
    return {
      id: row.id,
      label: mailSendLabel(row.kind),
      to: row.recipient || payload.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      sentAt: stamp(row.sent_at),
    };
  });
}
