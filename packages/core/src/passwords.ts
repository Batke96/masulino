import { createHash, randomBytes } from "node:crypto";
import { rows, withIdentity, withPublic, type Tx } from "@masulino/database";
import { sql } from "drizzle-orm";
import { IDENTITY_ISSUER } from "./platform";

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

export function temporaryPassword(): string {
  const bytes = randomBytes(16);
  let value = "";
  for (const byte of bytes) value += alphabet[byte % alphabet.length] ?? "A";
  return value;
}

export async function markPasswordMustChange(
  tx: Tx,
  principalId: string,
  required: boolean,
): Promise<void> {
  await tx.execute(sql`select app.set_password_must_change(${principalId}::uuid, ${required})`);
}

export async function setPasswordMustChange(principalId: string, required: boolean): Promise<void> {
  await withPublic(async (tx) => {
    await markPasswordMustChange(tx, principalId, required);
  });
}

export async function readPasswordMustChange(principalId: string, subject: string): Promise<boolean> {
  return withIdentity({ issuer: IDENTITY_ISSUER, subject, principalId }, async (tx) => {
    const found = await rows<{ password_must_change: boolean | string }>(
      tx,
      sql`select password_must_change from principals where id = ${principalId}`,
    );
    const value = found[0]?.password_must_change;
    return value === true || value === "t" || value === "true";
  });
}

export async function findPrincipalBySubject(subject: string): Promise<{ id: string } | null> {
  return withIdentity({ issuer: IDENTITY_ISSUER, subject }, async (tx) => {
    const found = await rows<{ id: string }>(
      tx,
      sql`select id from principals where issuer = ${IDENTITY_ISSUER} and subject = ${subject}`,
    );
    return found[0] ?? null;
  });
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function issuePasswordReset(input: {
  principalId: string;
  subject: string;
}): Promise<string | null> {
  const token = randomBytes(32).toString("base64url");
  const hash = tokenHash(token);
  const stored = await withPublic(async (tx) => {
    const recent = await rows<{ count: number }>(
      tx,
      sql`
        select count(*)::int as count
        from password_resets
        where principal_id = ${input.principalId}
          and created_at > now() - interval '1 hour'
      `,
    );
    if ((recent[0]?.count ?? 0) >= 3) return false;
    await tx.execute(sql`
      insert into password_resets (principal_id, subject, token_hash, expires_at)
      values (${input.principalId}, ${input.subject}, ${hash}, now() + interval '30 minutes')
    `);
    return true;
  });
  return stored ? token : null;
}

export async function consumePasswordReset(
  token: string,
): Promise<{ principalId: string; subject: string } | null> {
  const hash = tokenHash(token);
  return withPublic(async (tx) => {
    const found = await rows<{ principal_id: string; subject: string }>(
      tx,
      sql`
        update password_resets
        set used_at = now()
        where token_hash = ${hash}
          and used_at is null
          and expires_at > now()
        returning principal_id, subject
      `,
    );
    const row = found[0];
    if (!row) return null;
    return { principalId: row.principal_id, subject: row.subject };
  });
}
