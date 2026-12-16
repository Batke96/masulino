import { AppError } from "@masulino/contracts";
import type { StaffCredentialPort } from "@masulino/core";
import { getAuthDb } from "@masulino/database";
import { sql } from "drizzle-orm";
import { getAuth } from "./auth";

function authRows<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  if (result && typeof result === "object" && "rows" in result) {
    return (result as { rows: T[] }).rows;
  }
  return [];
}

export const staffCredentials: StaffCredentialPort = {
  async provision(input) {
    const context = await getAuth().$context;
    const email = input.email.toLowerCase();
    const existing = await context.internalAdapter.findUserByEmail(email);
    if (existing?.user) throw new AppError("conflict", "email_taken");
    const hash = await context.password.hash(input.password);
    let userId: string | null = null;
    try {
      const user = await context.internalAdapter.createUser({
        email,
        name: input.name,
        emailVerified: true,
      }, { method: "email-password" });
      if (!user?.id) throw new AppError("conflict", "login_not_created");
      userId = user.id;
      await context.internalAdapter.linkAccount({
        userId: user.id,
        accountId: user.id,
        providerId: "credential",
        password: hash,
      });
      return { subject: user.id };
    } catch (error) {
      if (userId) {
        try {
          await context.internalAdapter.deleteUser(userId);
        } catch {
          console.error("staff login was not retired");
        }
      }
      if (error instanceof AppError) throw error;
      console.error("staff login was not created");
      throw new AppError("conflict", "login_not_created");
    }
  },

  async retire(subject) {
    const context = await getAuth().$context;
    const existing = await context.internalAdapter.findUserById(subject);
    if (!existing) return;
    await context.internalAdapter.deleteUser(subject);
  },

  async verifyPassword(subject, password) {
    const result = await getAuthDb().execute(sql`
      select password from identity.account
      where user_id = ${subject} and provider_id = 'credential'
      limit 1
    `);
    const hash = authRows<{ password: string | null }>(result)[0]?.password;
    if (!hash) return false;
    const context = await getAuth().$context;
    return context.password.verify({ hash, password });
  },

  async replacePassword(subject, password) {
    const context = await getAuth().$context;
    const hash = await context.password.hash(password);
    await getAuthDb().execute(sql`
      update identity.account
      set password = ${hash}, updated_at = now()
      where user_id = ${subject} and provider_id = 'credential'
    `);
  },

  async revokeSessions(subject, keepToken) {
    if (keepToken) {
      await getAuthDb().execute(sql`
        delete from identity.session
        where user_id = ${subject} and token <> ${keepToken}
      `);
      return;
    }
    await getAuthDb().execute(sql`delete from identity.session where user_id = ${subject}`);
  },
};
