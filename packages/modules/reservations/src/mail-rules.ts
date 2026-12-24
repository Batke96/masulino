import {
  AppError,
  defaultMailRule,
  isSystemMailRule,
  systemMailRuleKeys,
  type MailRule,
  type MailRuleCreate,
  type MailRuleEvent,
  type MailRuleUpdate,
  type ReservationMailPayload,
} from "@masulino/contracts";
import { insertAudit, requirePermission, type ActorContext } from "@masulino/core";
import { rows, withTenant, type Tx } from "@masulino/database";
import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { reminderAt } from "./time";

export const mailJobType: Record<string, string> = {
  confirmation: "reservation.confirmation",
  confirmation_comfort: "reservation.confirmation",
  confirmation_deluxe: "reservation.confirmation",
  confirmation_kita: "reservation.confirmation",
  reminder: "reservation.reminder",
  rejection: "website_request.rejection",
  cancellation: "reservation.cancellation",
  intake: "website_request.received",
  reschedule: "reservation.rescheduled",
  application: "website_application.received",
};

export const mailOutboxTypes = [
  "reservation.confirmation",
  "reservation.reminder",
  "reservation.cancellation",
  "website_request.rejection",
  "website_request.received",
  "reservation.rescheduled",
  "website_application.received",
  "mail.rule",
] as const;

type MailRuleRow = {
  id: string;
  key: string;
  label: string;
  event: MailRuleEvent;
  enabled: boolean;
  subject: string;
  body: string;
  schedule_days_before: number | null;
  schedule_minute_of_day: number | null;
};

function toRule(row: MailRuleRow): MailRule {
  return {
    key: row.key,
    label: row.label,
    event: row.event,
    enabled: row.enabled,
    subject: row.subject,
    text: row.body,
    scheduleDaysBefore: row.schedule_days_before,
    scheduleMinuteOfDay: row.schedule_minute_of_day,
    system: isSystemMailRule(row.key),
  };
}

export function jobTypeFor(rule: MailRule): string {
  return mailJobType[rule.key] ?? "mail.rule";
}

export function payloadWithRule(rule: MailRule | null, payload: ReservationMailPayload): ReservationMailPayload | null {
  if (rule && !rule.enabled) return null;
  if (!rule?.subject.trim() || !rule.text.trim()) return payload;
  return { ...payload, kind: rule.key, templateSubject: rule.subject, templateText: rule.text };
}

export function reminderSchedule(rule: MailRule | null): { daysBefore: number; minuteOfDay: number } {
  return {
    daysBefore: rule?.scheduleDaysBefore ?? 1,
    minuteOfDay: rule?.scheduleMinuteOfDay ?? 9 * 60,
  };
}

export async function ensureMailRules(tx: Tx, tenantId: string): Promise<void> {
  for (const key of systemMailRuleKeys) {
    const rule = defaultMailRule(key);
    await tx.execute(sql`
      insert into mail_rules (
        tenant_id, key, label, event, enabled, subject, body, schedule_days_before, schedule_minute_of_day
      ) values (
        ${tenantId},
        ${rule.key},
        ${rule.label},
        ${rule.event},
        ${rule.enabled},
        ${rule.subject},
        ${rule.text},
        ${rule.scheduleDaysBefore},
        ${rule.scheduleMinuteOfDay}
      )
      on conflict (tenant_id, key) do nothing
    `);
  }
}

async function selectRules(tx: Tx, tenantId: string): Promise<MailRuleRow[]> {
  return rows<MailRuleRow>(
    tx,
    sql`
      select id, key, label, event, enabled, subject, body, schedule_days_before, schedule_minute_of_day
      from mail_rules
      where tenant_id = ${tenantId}
      order by case key
        when 'confirmation_comfort' then 1
        when 'confirmation_deluxe' then 2
        when 'confirmation_kita' then 3
        when 'reminder' then 4
        when 'rejection' then 5
        when 'cancellation' then 6
        when 'intake' then 7
        when 'reschedule' then 8
        when 'application' then 9
        else 10
      end, label
    `,
  );
}

export async function readMailRule(tx: Tx, tenantId: string, key: string): Promise<MailRule | null> {
  const found = await rows<MailRuleRow>(
    tx,
    sql`
      select id, key, label, event, enabled, subject, body, schedule_days_before, schedule_minute_of_day
      from mail_rules
      where tenant_id = ${tenantId} and key = ${key}
      limit 1
    `,
  );
  const row = found[0];
  return row ? toRule(row) : null;
}

export async function readMailRulesForEvent(tx: Tx, tenantId: string, event: MailRuleEvent): Promise<MailRule[]> {
  const found = await rows<MailRuleRow>(
    tx,
    sql`
      select id, key, label, event, enabled, subject, body, schedule_days_before, schedule_minute_of_day
      from mail_rules
      where tenant_id = ${tenantId} and event = ${event}
      order by key
    `,
  );
  return found.map(toRule);
}

export async function listMailRules(actor: ActorContext): Promise<MailRule[]> {
  requirePermission(actor, "core.records.manage");
  return withTenant(actor.tenantId, async (tx) => {
    await ensureMailRules(tx, actor.tenantId);
    const found = await selectRules(tx, actor.tenantId);
    return found.map(toRule);
  });
}

function asObject(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === "object") return { ...(parsed as Record<string, unknown>) };
    } catch {
      return {};
    }
  }
  if (value && typeof value === "object") return { ...(value as Record<string, unknown>) };
  return {};
}

function assertSchedule(event: MailRuleEvent, days: number | null, minute: number | null): void {
  const timed = event === "reservation.reminder";
  const hasSchedule = days !== null && minute !== null;
  const hasAny = days !== null || minute !== null;
  if (timed ? !hasSchedule : hasAny) throw new AppError("validation", "mail_rule");
}

async function refreshPending(tx: Tx, tenantId: string, rule: MailRule): Promise<void> {
  const jobType = jobTypeFor(rule);
  if (rule.event === "reservation.reminder" && !rule.enabled) {
    await tx.execute(sql`
      update outbox_jobs
      set status = 'failed', last_error = 'invalidated', locked_at = null
      where tenant_id = ${tenantId}
        and status in ('pending', 'claimed')
        and job_type = ${jobType}
        and payload->>'kind' = ${rule.key}
    `);
    return;
  }
  const pending = await rows<{ id: string; payload: unknown; timezone: string | null }>(
    tx,
    sql`
      select j.id, j.payload, l.timezone
      from outbox_jobs j
      left join reservations r
        on r.tenant_id = j.tenant_id
       and r.id::text = j.payload->>'reservationId'
      left join locations l on l.tenant_id = r.tenant_id and l.id = r.location_id
      where j.tenant_id = ${tenantId}
        and j.status = 'pending'
        and j.job_type = ${jobType}
        and j.payload->>'kind' = ${rule.key}
    `,
  );
  for (const job of pending) {
    const payload = asObject(job.payload);
    payload.templateSubject = rule.subject;
    payload.templateText = rule.text;
    let availableAt: string | null = null;
    if (rule.event === "reservation.reminder" && typeof payload.localDate === "string") {
      try {
        availableAt = reminderAt(payload.localDate, job.timezone || "Europe/Berlin", reminderSchedule(rule)).toISOString();
      } catch {
        availableAt = null;
      }
    }
    const payloadJson = JSON.stringify(payload);
    if (availableAt) {
      await tx.execute(sql`
        update outbox_jobs
        set payload = ${payloadJson}::jsonb,
            available_at = ${availableAt}::timestamptz
        where id = ${job.id} and status = 'pending'
      `);
    } else {
      await tx.execute(sql`
        update outbox_jobs
        set payload = ${payloadJson}::jsonb
        where id = ${job.id} and status = 'pending'
      `);
    }
  }
}

export async function saveMailRule(args: {
  actor: ActorContext;
  input: MailRuleUpdate;
  correlationId: string;
}): Promise<MailRule> {
  requirePermission(args.actor, "core.records.manage");
  return withTenant(args.actor.tenantId, async (tx) => {
    await ensureMailRules(tx, args.actor.tenantId);
    const current = await readMailRule(tx, args.actor.tenantId, args.input.key);
    if (!current) throw new AppError("not_found", "mail_rule");
    assertSchedule(current.event, args.input.scheduleDaysBefore, args.input.scheduleMinuteOfDay);
    const updated = await rows<{ id: string }>(
      tx,
      sql`
        update mail_rules
        set enabled = ${args.input.enabled},
            subject = ${args.input.subject},
            body = ${args.input.text},
            schedule_days_before = ${args.input.scheduleDaysBefore},
            schedule_minute_of_day = ${args.input.scheduleMinuteOfDay},
            updated_at = now()
        where tenant_id = ${args.actor.tenantId} and key = ${args.input.key}
        returning id
      `,
    );
    const saved = updated[0];
    if (!saved) throw new AppError("not_found", "mail_rule");
    const rule = await readMailRule(tx, args.actor.tenantId, args.input.key);
    if (!rule) throw new AppError("not_found", "mail_rule");
    await refreshPending(tx, args.actor.tenantId, rule);
    await insertAudit(tx, {
      tenantId: args.actor.tenantId,
      actorPrincipalId: args.actor.principalId,
      action: "core.records.manage",
      targetType: "mail_rule",
      targetId: saved.id,
      outcome: "success",
      correlationId: args.correlationId,
      changes: {
        key: rule.key,
        enabled: rule.enabled,
        subject: rule.subject,
        scheduleDaysBefore: rule.scheduleDaysBefore,
        scheduleMinuteOfDay: rule.scheduleMinuteOfDay,
      },
    });
    return rule;
  });
}

export async function createMailRule(args: {
  actor: ActorContext;
  input: MailRuleCreate;
  correlationId: string;
}): Promise<MailRule> {
  requirePermission(args.actor, "core.records.manage");
  const reminder = args.input.event === "reservation.reminder";
  const days = reminder ? (args.input.scheduleDaysBefore ?? 1) : null;
  const minute = reminder ? (args.input.scheduleMinuteOfDay ?? 9 * 60) : null;
  assertSchedule(args.input.event, days, minute);
  const key = `custom_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  return withTenant(args.actor.tenantId, async (tx) => {
    await ensureMailRules(tx, args.actor.tenantId);
    const inserted = await rows<{ id: string }>(
      tx,
      sql`
        insert into mail_rules (
          tenant_id, key, label, event, enabled, subject, body, schedule_days_before, schedule_minute_of_day
        ) values (
          ${args.actor.tenantId},
          ${key},
          ${args.input.label},
          ${args.input.event},
          ${args.input.enabled},
          ${args.input.subject},
          ${args.input.text},
          ${days},
          ${minute}
        )
        returning id
      `,
    );
    const saved = inserted[0];
    if (!saved) throw new AppError("conflict", "mail_rule");
    const rule = await readMailRule(tx, args.actor.tenantId, key);
    if (!rule) throw new AppError("not_found", "mail_rule");
    await insertAudit(tx, {
      tenantId: args.actor.tenantId,
      actorPrincipalId: args.actor.principalId,
      action: "core.records.manage",
      targetType: "mail_rule",
      targetId: saved.id,
      outcome: "success",
      correlationId: args.correlationId,
      changes: { key: rule.key, event: rule.event, enabled: rule.enabled },
    });
    return rule;
  });
}

export async function removeMailRule(args: {
  actor: ActorContext;
  key: string;
  correlationId: string;
}): Promise<void> {
  requirePermission(args.actor, "core.records.manage");
  if (isSystemMailRule(args.key)) throw new AppError("conflict", "mail_rule");
  return withTenant(args.actor.tenantId, async (tx) => {
    const removed = await rows<{ id: string }>(
      tx,
      sql`
        delete from mail_rules
        where tenant_id = ${args.actor.tenantId} and key = ${args.key}
        returning id
      `,
    );
    const saved = removed[0];
    if (!saved) throw new AppError("not_found", "mail_rule");
    await insertAudit(tx, {
      tenantId: args.actor.tenantId,
      actorPrincipalId: args.actor.principalId,
      action: "core.records.manage",
      targetType: "mail_rule",
      targetId: saved.id,
      outcome: "success",
      correlationId: args.correlationId,
      changes: { key: args.key, removed: true },
    });
  });
}
