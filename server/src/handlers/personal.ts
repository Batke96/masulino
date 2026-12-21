import { randomUUID } from "node:crypto";
import { AppError, isAppError } from "@masulino/contracts";
import {
  acceptInvitation,
  ensurePrincipal,
  inviteStaff,
  previewInvitation,
} from "@masulino/core";
import { readSmtpConfig, sendSmtpMail } from "@masulino/reservations";
import {
  linkEmployeePrincipal,
  readInviteEmployee,
  readPersonalRoster,
  removePersonalEmployee,
  savePersonalRoster,
  type RosterState,
} from "@masulino/workforce";
import { env } from "../env";
import { errorResponse, json } from "../errors";
import { resolveDefaultScope } from "../session";
import { staffCredentials } from "../staff-credentials";

function asState(body: unknown): RosterState {
  if (!body || typeof body !== "object" || !("state" in body)) throw new AppError("validation", "state");
  return (body as { state: RosterState }).state;
}

async function saveFrom(request: Request): Promise<Response> {
  try {
    const resolved = await resolveDefaultScope(request);
    const state = asState(await request.json());
    const saved = await savePersonalRoster({
      actor: resolved.actor,
      locationId: resolved.locationId,
      state,
      correlationId: randomUUID(),
    });
    return json({ source: "live", state: saved });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handlePersonalGet(request: Request): Promise<Response> {
  try {
    const resolved = await resolveDefaultScope(request);
    const state = await readPersonalRoster(resolved.actor, resolved.locationId);
    return json({ source: "live", state });
  } catch (error) {
    return errorResponse(error);
  }
}

export const handlePersonalSave = saveFrom;
export const handlePersonalEmployees = saveFrom;
export const handlePersonalRules = saveFrom;
export const handlePersonalShifts = saveFrom;
export const handlePersonalPunches = saveFrom;
export const handlePersonalRestore = saveFrom;

export async function handlePersonalRemove(request: Request): Promise<Response> {
  try {
    const resolved = await resolveDefaultScope(request);
    const body = (await request.json()) as { employeeId?: string };
    if (!body.employeeId) return json({ error: "validation", details: "employee" }, 400);
    const state = await removePersonalEmployee({
      actor: resolved.actor,
      locationId: resolved.locationId,
      employeeId: body.employeeId,
      correlationId: randomUUID(),
    });
    return json({ source: "live", state });
  } catch (error) {
    return errorResponse(error);
  }
}

function inviteRole(role: string): "lead" | "employee" {
  return role === "schichtleiter" || role === "leitung" ? "lead" : "employee";
}

function inviteLink(tokenPath: string): string {
  const origin = env().BETTER_AUTH_URL.replace(/\/$/, "");
  return `${origin}${tokenPath}`;
}

export async function handlePersonalInvite(request: Request): Promise<Response> {
  try {
    const resolved = await resolveDefaultScope(request);
    const body = (await request.json()) as { employeeId?: string };
    if (!body.employeeId) return json({ error: "validation", details: "employee" }, 400);
    const employee = await readInviteEmployee(resolved.actor, resolved.locationId, body.employeeId);
    if (employee.principalId) throw new AppError("conflict", "already_linked");
    const email = employee.email.trim().toLowerCase();
    if (!email) throw new AppError("validation", "email");
    const created = await inviteStaff(
      resolved.actor,
      {
        email,
        roleKey: inviteRole(employee.role),
        locationId: resolved.locationId,
        employeeId: employee.id,
      },
      randomUUID(),
    );
    let mailed = false;
    try {
      readSmtpConfig();
      await sendSmtpMail({
        to: email,
        subject: "Einladung zu Masulino",
        text: [
          `Hallo ${employee.name},`,
          "",
          "du bist eingeladen, den Arbeitsplatz von Masulino zu nutzen.",
          "Der Link gilt 7 Tage.",
          "",
          inviteLink(created.acceptPath),
          "",
          "Wenn du diese Einladung nicht erwartet hast, ignoriere diese Mail.",
        ].join("\n"),
      });
      mailed = true;
    } catch {
      mailed = false;
    }
    const state = await readPersonalRoster(resolved.actor, resolved.locationId);
    return json({ source: "live", state, mailed, acceptPath: created.acceptPath });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleInvitationPreview(request: Request): Promise<Response> {
  try {
    const token = new URL(request.url).searchParams.get("token") ?? "";
    if (token.length < 20) return json({ error: "not_found" }, 404);
    const preview = await previewInvitation(token);
    if (!preview) return json({ error: "not_found" }, 404);
    return json({ source: "live", email: preview.email, roleKey: preview.roleKey, expiresAt: preview.expiresAt });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleInvitationAccept(request: Request): Promise<Response> {
  let subject: string | null = null;
  try {
    const body = (await request.json()) as { token?: string; name?: string; password?: string };
    const token = body.token?.trim() ?? "";
    const name = body.name?.trim() ?? "";
    const password = body.password ?? "";
    if (token.length < 20 || name.length < 1 || name.length > 120 || password.length < 12 || password.length > 200) {
      return json({ error: "validation", details: "invitation" }, 400);
    }
    const preview = await previewInvitation(token);
    if (!preview) throw new AppError("not_found", "invitation");
    const provisioned = await staffCredentials.provision({ email: preview.email, name, password });
    subject = provisioned.subject;
    const principalId = await ensurePrincipal({ id: subject, email: preview.email, name });
    const accepted = await acceptInvitation({
      token,
      principalId,
      subject,
      email: preview.email,
      correlationId: randomUUID(),
    });
    subject = null;
    if (accepted.employeeId) {
      await linkEmployeePrincipal({
        tenantId: accepted.tenantId,
        employeeId: accepted.employeeId,
        principalId,
      });
    }
    return json({ source: "live", accepted: true });
  } catch (error) {
    if (subject) {
      try {
        await staffCredentials.retire(subject);
      } catch {
        console.error("invitation login was not retired");
      }
    }
    if (isAppError(error)) return errorResponse(error);
    return errorResponse(error);
  }
}
