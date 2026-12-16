import { randomUUID } from "node:crypto";
import {
  AppError,
  changePasswordSchema,
  forgotPasswordSchema,
  removeStaffAccountSchema,
  resetPasswordSchema,
} from "@masulino/contracts";
import {
  consumePasswordReset,
  findPrincipalBySubject,
  issuePasswordReset,
  listMemberships,
  readPasswordMustChange,
  resetStaffPassword,
  setPasswordMustChange,
} from "@masulino/core";
import { readSmtpConfig, sendSmtpMail } from "@masulino/reservations";
import { getAuth } from "../auth";
import { env } from "../env";
import { errorResponse, json } from "../errors";
import { staffCredentials } from "../staff-credentials";
import { getStaffSession, requireActor, requireStaffSession } from "../session";

const resetReply = {
  ok: true,
  message: "Wenn ein Konto mit dieser Adresse besteht, geht ein Link hinaus. Er gilt 30 Minuten.",
};

export async function blockUntilPasswordChange(request: Request): Promise<Response | null> {
  const staff = await getStaffSession(request);
  if (!staff) return null;
  const required = await readPasswordMustChange(staff.principalId, staff.user.id);
  if (!required) return null;
  return json({ error: "forbidden", details: "password_change_required" }, 403);
}

async function actorFor(request: Request) {
  const staff = await requireStaffSession(request);
  const membership = staff.memberships.find((item) => item.status === "active");
  if (!membership) throw new AppError("forbidden", "membership");
  return requireActor(request, membership.tenant_id);
}

export async function handleChangePassword(request: Request): Promise<Response> {
  try {
    const staff = await requireStaffSession(request);
    const body: unknown = await request.json().catch(() => null);
    const parsed = changePasswordSchema.safeParse(body);
    if (!parsed.success) throw new AppError("validation", "password_length");
    const matches = await staffCredentials.verifyPassword(staff.user.id, parsed.data.currentPassword);
    if (!matches) throw new AppError("validation", "password_rejected");
    await staffCredentials.replacePassword(staff.user.id, parsed.data.newPassword);
    await staffCredentials.revokeSessions(staff.user.id, staff.sessionToken);
    await setPasswordMustChange(staff.principalId, false);
    return json({ changed: true });
  } catch (error) {
    return errorResponse(error);
  }
}

function resetLink(token: string): string {
  const origin = env().BETTER_AUTH_URL.replace(/\/$/, "");
  return `${origin}/?passwort=${encodeURIComponent(token)}`;
}

async function deliverReset(email: string, token: string): Promise<void> {
  const link = resetLink(token);
  const config = readSmtpConfig();
  await sendSmtpMail(
    {
      to: email,
      subject: "Neues Passwort für Masulino",
      text: [
        "Jemand hat ein neues Passwort für dieses Konto angefordert.",
        "Der Link gilt 30 Minuten und nur einmal.",
        "",
        link,
        "",
        "Wenn du das nicht warst, ignoriere diese Mail. Das bisherige Passwort bleibt gültig.",
      ].join("\n"),
    },
    config,
  );
}

export async function handleForgotPassword(
  request: Request,
  mailer: (email: string, token: string) => Promise<void> = deliverReset,
): Promise<Response> {
  try {
    const body: unknown = await request.json().catch(() => null);
    const parsed = forgotPasswordSchema.safeParse(body);
    if (!parsed.success) return json(resetReply);
    const email = parsed.data.email.trim().toLowerCase();
    try {
      const context = await getAuth().$context;
      const existing = await context.internalAdapter.findUserByEmail(email);
      const user = existing?.user;
      if (user?.id) {
        const principal = await findPrincipalBySubject(user.id);
        const memberships = principal ? await listMemberships(principal.id, user.id) : [];
        const active = memberships.some((item) => item.status === "active");
        if (principal && active) {
          let smtpReady = true;
          try {
            readSmtpConfig();
          } catch {
            smtpReady = false;
          }
          if (smtpReady) {
            const token = await issuePasswordReset({ principalId: principal.id, subject: user.id });
            if (token) await mailer(email, token);
          }
        }
      }
    } catch {
      console.error("password reset mail was not sent");
    }
    return json(resetReply);
  } catch {
    return json(resetReply);
  }
}

export async function handleResetPassword(request: Request): Promise<Response> {
  try {
    const body: unknown = await request.json().catch(() => null);
    const parsed = resetPasswordSchema.safeParse(body);
    if (!parsed.success) throw new AppError("validation", "password_length");
    const consumed = await consumePasswordReset(parsed.data.token);
    if (!consumed) throw new AppError("validation", "reset_invalid");
    await staffCredentials.replacePassword(consumed.subject, parsed.data.password);
    await staffCredentials.revokeSessions(consumed.subject);
    await setPasswordMustChange(consumed.principalId, false);
    return json({ changed: true });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleResetStaffPassword(request: Request): Promise<Response> {
  try {
    const actor = await actorFor(request);
    const body: unknown = await request.json().catch(() => null);
    const parsed = removeStaffAccountSchema.safeParse(body);
    if (!parsed.success) throw new AppError("validation", "invalid_staff_account");
    const reset = await resetStaffPassword(actor, parsed.data.membershipId, randomUUID(), staffCredentials);
    return json({ email: reset.email, password: reset.password });
  } catch (error) {
    return errorResponse(error);
  }
}
