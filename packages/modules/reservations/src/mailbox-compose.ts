import { AppError } from "@masulino/contracts";
import { insertAudit, requirePermission, type ActorContext } from "@masulino/core";
import { rows, withTenant } from "@masulino/database";
import { sql } from "drizzle-orm";

export type MailboxTemplate = {
  id: string;
  name: string;
  subject: string;
  text: string;
};

export type MailboxCompose = {
  signature: string;
  templates: MailboxTemplate[];
};

function clean(value: string, max: number): string {
  return value.trim().slice(0, max);
}

export function withSignature(text: string, signature: string): string {
  const body = text.trim();
  const sign = signature.trim();
  if (!sign) return body;
  if (body.endsWith(sign)) return body;
  return `${body}\n\n${sign}`;
}

export async function readMailboxCompose(actor: ActorContext): Promise<MailboxCompose> {
  requirePermission(actor, "core.records.manage");
  return withTenant(actor.tenantId, async (tx) => {
    const signature = await rows<{ body: string }>(
      tx,
      sql`select body from mailbox_signature where tenant_id = ${actor.tenantId} limit 1`,
    );
    const templates = await rows<{ id: string; name: string; subject: string; body: string }>(
      tx,
      sql`
        select id::text as id, name, subject, body
        from mailbox_templates
        where tenant_id = ${actor.tenantId}
        order by name
      `,
    );
    return {
      signature: signature[0]?.body ?? "",
      templates: templates.map((row) => ({
        id: row.id,
        name: row.name,
        subject: row.subject,
        text: row.body,
      })),
    };
  });
}

export async function saveMailboxSignature(args: {
  actor: ActorContext;
  body: string;
  correlationId: string;
}): Promise<string> {
  requirePermission(args.actor, "core.records.manage");
  const body = args.body.trim();
  if (body.length > 4000) throw new AppError("validation", "signature");
  return withTenant(args.actor.tenantId, async (tx) => {
    await tx.execute(sql`
      insert into mailbox_signature (tenant_id, body, updated_at)
      values (${args.actor.tenantId}, ${body}, now())
      on conflict (tenant_id) do update set body = excluded.body, updated_at = now()
    `);
    await insertAudit(tx, {
      tenantId: args.actor.tenantId,
      actorPrincipalId: args.actor.principalId,
      action: "core.records.manage",
      targetType: "mailbox_signature",
      targetId: args.actor.tenantId,
      outcome: "success",
      correlationId: args.correlationId,
      changes: { length: body.length },
    });
    return body;
  });
}

export async function saveMailboxTemplate(args: {
  actor: ActorContext;
  id?: string;
  name: string;
  subject: string;
  text: string;
  correlationId: string;
}): Promise<MailboxTemplate> {
  requirePermission(args.actor, "core.records.manage");
  const name = clean(args.name, 80);
  const subject = clean(args.subject, 200);
  const text = clean(args.text, 8000);
  if (!name || !subject || !text) throw new AppError("validation", "template");
  return withTenant(args.actor.tenantId, async (tx) => {
    const saved = args.id
      ? await rows<{ id: string }>(
        tx,
        sql`
          update mailbox_templates
          set name = ${name}, subject = ${subject}, body = ${text}, updated_at = now()
          where tenant_id = ${args.actor.tenantId} and id = ${args.id}::uuid
          returning id::text as id
        `,
      )
      : await rows<{ id: string }>(
        tx,
        sql`
          insert into mailbox_templates (tenant_id, name, subject, body)
          values (${args.actor.tenantId}, ${name}, ${subject}, ${text})
          returning id::text as id
        `,
      );
    const row = saved[0];
    if (!row) throw new AppError("not_found", "template");
    await insertAudit(tx, {
      tenantId: args.actor.tenantId,
      actorPrincipalId: args.actor.principalId,
      action: "core.records.manage",
      targetType: "mailbox_template",
      targetId: row.id,
      outcome: "success",
      correlationId: args.correlationId,
      changes: { name },
    });
    return { id: row.id, name, subject, text };
  });
}

export async function removeMailboxTemplate(args: {
  actor: ActorContext;
  id: string;
  correlationId: string;
}): Promise<void> {
  requirePermission(args.actor, "core.records.manage");
  return withTenant(args.actor.tenantId, async (tx) => {
    const removed = await rows<{ id: string }>(
      tx,
      sql`
        delete from mailbox_templates
        where tenant_id = ${args.actor.tenantId} and id = ${args.id}::uuid
        returning id::text as id
      `,
    );
    if (!removed[0]) throw new AppError("not_found", "template");
    await insertAudit(tx, {
      tenantId: args.actor.tenantId,
      actorPrincipalId: args.actor.principalId,
      action: "core.records.manage",
      targetType: "mailbox_template",
      targetId: args.id,
      outcome: "success",
      correlationId: args.correlationId,
      changes: { removed: true },
    });
  });
}
