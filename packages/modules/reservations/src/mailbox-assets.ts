import { AppError } from "@masulino/contracts";
import { insertAudit, requirePermission, type ActorContext } from "@masulino/core";
import { rows, withTenant } from "@masulino/database";
import { sql } from "drizzle-orm";
import sharp from "sharp";

export type MailboxAsset = {
  id: string;
  name: string;
  contentType: "image/png" | "image/jpeg" | "image/svg+xml";
};

const allowed = new Set(["image/png", "image/jpeg", "image/svg+xml"]);
const maxBytes = 1_500_000;

function cleanName(value: string): string {
  return value.trim().slice(0, 80);
}

export function sanitizeSvg(source: string): string {
  const svg = source.trim();
  if (!svg.includes("<svg") || svg.length > maxBytes) {
    throw new AppError("validation", "svg");
  }
  if (/<script|on[a-z]+\s*=|javascript:|foreignObject/i.test(svg)) {
    throw new AppError("validation", "svg");
  }
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
}

async function pngFromSvg(svg: string): Promise<Buffer> {
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export async function listMailboxAssets(actor: ActorContext): Promise<MailboxAsset[]> {
  requirePermission(actor, "core.records.manage");
  return withTenant(actor.tenantId, async (tx) => {
    const found = await rows<{ id: string; name: string; content_type: MailboxAsset["contentType"] }>(
      tx,
      sql`
        select id::text as id, name, content_type
        from mailbox_assets
        where tenant_id = ${actor.tenantId}
        order by name
      `,
    );
    return found.map((row) => ({ id: row.id, name: row.name, contentType: row.content_type }));
  });
}

export async function readMailboxAssetPreview(
  actor: ActorContext,
  id: string,
): Promise<{ contentType: string; content: Buffer }> {
  requirePermission(actor, "core.records.manage");
  return withTenant(actor.tenantId, async (tx) => {
    const found = await rows<{ content_type: string; preview: Buffer }>(
      tx,
      sql`
        select content_type, preview
        from mailbox_assets
        where tenant_id = ${actor.tenantId} and id = ${id}::uuid
        limit 1
      `,
    );
    const row = found[0];
    if (!row) throw new AppError("not_found", "asset");
    return { contentType: row.content_type, content: row.preview };
  });
}

export async function saveMailboxAsset(args: {
  actor: ActorContext;
  name: string;
  contentType: string;
  data: Buffer;
  correlationId: string;
}): Promise<MailboxAsset> {
  requirePermission(args.actor, "core.records.manage");
  const name = cleanName(args.name);
  if (!name || !allowed.has(args.contentType) || args.data.length === 0 || args.data.length > maxBytes) {
    throw new AppError("validation", "asset");
  }
  let preview = args.data;
  let sendPng = args.data;
  const contentType = args.contentType as MailboxAsset["contentType"];
  if (contentType === "image/svg+xml") {
    const svg = sanitizeSvg(args.data.toString("utf8"));
    preview = Buffer.from(svg, "utf8");
    sendPng = await pngFromSvg(svg);
  } else if (contentType === "image/jpeg") {
    sendPng = await sharp(args.data).png().toBuffer();
  } else {
    const meta = await sharp(args.data).metadata();
    if (meta.format !== "png") throw new AppError("validation", "asset");
  }
  return withTenant(args.actor.tenantId, async (tx) => {
    const saved = await rows<{ id: string; name: string; content_type: MailboxAsset["contentType"] }>(
      tx,
      sql`
        insert into mailbox_assets (tenant_id, name, content_type, preview, send_png)
        values (${args.actor.tenantId}, ${name}, ${contentType}, ${preview}, ${sendPng})
        on conflict (tenant_id, name) do update
          set content_type = excluded.content_type,
              preview = excluded.preview,
              send_png = excluded.send_png
        returning id::text as id, name, content_type
      `,
    );
    const row = saved[0];
    if (!row) throw new AppError("conflict", "asset");
    await insertAudit(tx, {
      tenantId: args.actor.tenantId,
      actorPrincipalId: args.actor.principalId,
      action: "core.records.manage",
      targetType: "mailbox_asset",
      targetId: row.id,
      outcome: "success",
      correlationId: args.correlationId,
      changes: { name, contentType },
    });
    return { id: row.id, name: row.name, contentType: row.content_type };
  });
}

export async function removeMailboxAsset(args: {
  actor: ActorContext;
  id: string;
  correlationId: string;
}): Promise<void> {
  requirePermission(args.actor, "core.records.manage");
  await withTenant(args.actor.tenantId, async (tx) => {
    await rows(
      tx,
      sql`delete from mailbox_assets where tenant_id = ${args.actor.tenantId} and id = ${args.id}::uuid`,
    );
    await insertAudit(tx, {
      tenantId: args.actor.tenantId,
      actorPrincipalId: args.actor.principalId,
      action: "core.records.manage",
      targetType: "mailbox_asset",
      targetId: args.id,
      outcome: "success",
      correlationId: args.correlationId,
    });
  });
}
