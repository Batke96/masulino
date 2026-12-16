import {
  AppError,
  defaultMailRule,
  mailRuleKeys,
  type MailRule,
  type MailRuleKey,
  type MailRuleUpdate,
  type ReservationMailPayload,
} from "@masulino/contracts";
import { insertAudit, requirePermission, type ActorContext } from "@masulino/core";
import { rows, withTenant, type Tx } from "@masulino/database";
import { sql } from "drizzle-orm";
import { reminderAt } from "./time";

export const mailJobType: Record<MailRuleKey, string> = {
  confirmation: "reservation.confirmation",
  reminder: "reservation.reminder",
  rejection: "website_request.rejection",
  cancellation: "reservation.cancellation",
};

type MailRuleRow = {
  id: string;
  key: MailRuleKey;
  label: string;
  event: MailRule["event"];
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
  };
}

export function payloadWithRule(rule: MailRule | null, payload: ReservationMailPayload): ReservationMailPayload | null {
  if (rule && !rule.enabled) return null;
  if (!rule?.subject.trim() || !rule.text.trim()) return payload;
  return { ...payload, templateSubject: rule.subject, templateText: rule.text };
}

export function reminderSchedule(rule: MailRule | null): { daysBefore: number; minuteOfDay: number } {
  return {
    daysBefore: rule?.scheduleDaysBefore ?? 1,
    minuteOfDay: rule?.scheduleMinuteOfDay ?? 9 * 60,
  };
}

export async function ensureMailRules(tx: Tx, tenantId: string): Promise<void> {
  for (const key of mailRuleKeys) {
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
        when 'confirmation' then 1
        when 'reminder' then 2
        when 'rejection' then 3
        when 'cancellation' then 4
        else 5
      end
    `,
  );
}

export async function readMailRule(tx: Tx, tenantId: string, key: MailRuleKey): Promise<MailRule | null> {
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

async function refreshPending(tx: Tx, tenantId: string, rule: MailRule): Promise<void> {
  const jobType = mailJobType[rule.key];
  if (rule.key === "reminder" && !rule.enabled) {
    await tx.execute(sql`
      update outbox_jobs
      set status = 'failed', last_error = 'invalidated', locked_at = null
      where tenant_id = ${tenantId}
        and status in ('pending', 'claimed')
        and job_type = ${jobType}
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
    `,
  );
  for (const job of pending) {
    const payload = asObject(job.payload);
    payload.templateSubject = rule.subject;
    payload.templateText = rule.text;
    let availableAt: string | null = null;
    if (rule.key === "reminder" && typeof payload.localDate === "string") {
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
