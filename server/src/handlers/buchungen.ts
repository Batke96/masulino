import { randomUUID } from "node:crypto";
import { isCalendarDate, websiteRequestDecisionSchema } from "@masulino/contracts";
import { defaultPreparationTasks, planSeating, seatFill } from "@masulino/indoor-play";
import {
  acceptOpenWebsiteRequests,
  acceptWebsiteRequest,
  deleteWebsiteRequest,
  listWebsiteRequests,
  previewOpenWebsiteRequests,
  readMailSendPreview,
  readIntakeSettings,
  rejectWebsiteRequest,
  reviewWebsiteRequest,
  saveIntakeSettings,
} from "@masulino/reservations";
import { errorResponse, json } from "../errors";
import { sendReadyMail } from "../outbox";
import { resolveDefaultScope } from "../session";

function parseIntakeBody(body: unknown): {
  autoAccept: boolean;
  acceptBirthday?: boolean;
  acceptKita?: boolean;
  keepFull?: boolean;
  acceptOpen?: boolean;
} | null {
  if (!body || typeof body !== "object") return null;
  const value = body as Record<string, unknown>;
  if (typeof value.autoAccept !== "boolean") return null;
  const next: {
    autoAccept: boolean;
    acceptBirthday?: boolean;
    acceptKita?: boolean;
    keepFull?: boolean;
    acceptOpen?: boolean;
  } = { autoAccept: value.autoAccept };
  for (const key of ["acceptBirthday", "acceptKita", "keepFull", "acceptOpen"] as const) {
    if (!(key in value)) continue;
    if (typeof value[key] !== "boolean") return null;
    next[key] = value[key];
  }
  return next;
}

async function deliverReadyMail(): Promise<void> {
  try {
    await sendReadyMail();
  } catch {
    // The booking is already stored. The daily cron retries the mail.
  }
}

export async function handleMailSendPreview(request: Request): Promise<Response> {
  try {
    const id = new URL(request.url).searchParams.get("id") ?? "";
    const resolved = await resolveDefaultScope(request);
    const mail = await readMailSendPreview({
      actor: resolved.actor,
      locationId: resolved.locationId,
      id,
    });
    return json({ source: "live", mail });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleListWebsiteRequests(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const scope = url.searchParams.get("scope") === "all" ? "all" : "open";
    const from = url.searchParams.get("from") ?? "";
    if (from && !isCalendarDate(from)) return json({ error: "validation", details: "date_range" }, 400);
    const resolved = await resolveDefaultScope(request);
    const requests = await listWebsiteRequests({
      actor: resolved.actor,
      locationId: resolved.locationId,
      scope,
      fromDate: from || undefined,
    });
    return json({ source: "live", requests });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleWebsiteDecision(
  request: Request,
  action: "bearbeitet" | "ablehnen" | "annehmen",
): Promise<Response> {
  try {
    const body: unknown = await request.json();
    const parsed = websiteRequestDecisionSchema.safeParse(body);
    if (!parsed.success) return json({ ok: false, reason: "Die Angaben sind unvollständig." }, 400);
    const resolved = await resolveDefaultScope(request);
    const shared = {
      actor: resolved.actor,
      locationId: resolved.locationId,
      requestId: parsed.data.id,
    };
    if (action === "bearbeitet") {
      const result = await reviewWebsiteRequest(shared);
      if (!result.ok) return json({ ok: false, reason: result.reason }, 409);
      return json({ ok: true });
    }
    if (action === "ablehnen") {
      const result = await rejectWebsiteRequest({ ...shared, reason: parsed.data.reason ?? "" });
      if (!result.ok) return json({ ok: false, reason: result.reason }, 409);
      await deliverReadyMail();
      return json({ ok: true });
    }
    const result = await acceptWebsiteRequest({
      ...shared,
      planFloor: planSeating,
      preparationTasks: defaultPreparationTasks(),
      correlationId: randomUUID(),
    });
    if (!result.ok) return json({ ok: false, reason: result.reason }, 409);
    await deliverReadyMail();
    return json({
      ok: true,
      reference: result.reference,
      localDate: result.localDate,
      localTime: result.localTime,
      durationMinutes: result.durationMinutes,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleReadIntakeSettings(request: Request): Promise<Response> {
  try {
    const resolved = await resolveDefaultScope(request);
    const settings = await readIntakeSettings({
      actor: resolved.actor,
      locationId: resolved.locationId,
    });
    return json({ source: "live", ...settings });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleSaveIntakeSettings(request: Request): Promise<Response> {
  try {
    const body: unknown = await request.json();
    const parsed = parseIntakeBody(body);
    if (!parsed) return json({ ok: false, reason: "Die Angaben sind unvollständig." }, 400);
    const resolved = await resolveDefaultScope(request);
    const previous = await readIntakeSettings({
      actor: resolved.actor,
      locationId: resolved.locationId,
    });
    const settings = await saveIntakeSettings({
      actor: resolved.actor,
      locationId: resolved.locationId,
      ...parsed,
      correlationId: randomUUID(),
    });
    const turnedOn = !previous.autoAccept && settings.autoAccept;
    return json({ ok: true, ...settings, acceptedOpen: 0, turnedOn });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handlePreviewIntake(request: Request): Promise<Response> {
  try {
    const includeStored = new URL(request.url).searchParams.get("includeStored") === "1";
    const resolved = await resolveDefaultScope(request);
    const rows = await previewOpenWebsiteRequests({
      actor: resolved.actor,
      locationId: resolved.locationId,
      planFloor: planSeating,
      includeStored,
    });
    return json({
      source: "live",
      rows: rows.map((row) => {
        const fill = seatFill(row.tables, row.people);
        return { ...row, seats: fill.seats, ratio: fill.ratio };
      }),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleAcceptOpenIntake(request: Request): Promise<Response> {
  try {
    const body: unknown = await request.json().catch(() => ({}));
    const includeStored =
      Boolean(body && typeof body === "object" && "includeStored" in body && (body as { includeStored?: unknown }).includeStored === true);
    const resolved = await resolveDefaultScope(request);
    const processed = await acceptOpenWebsiteRequests({
      actor: resolved.actor,
      locationId: resolved.locationId,
      planFloor: planSeating,
      preparationTasks: defaultPreparationTasks(),
      includeStored,
    });
    if (processed.accepted > 0) await deliverReadyMail();
    return json({ ok: true, acceptedOpen: processed.accepted, kept: processed.kept });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleDeleteWebsiteRequest(request: Request): Promise<Response> {
  try {
    const body: unknown = await request.json();
    const parsed = websiteRequestDecisionSchema.safeParse(body);
    if (!parsed.success) return json({ ok: false, reason: "Die Angaben sind unvollständig." }, 400);
    const resolved = await resolveDefaultScope(request);
    const result = await deleteWebsiteRequest({
      actor: resolved.actor,
      locationId: resolved.locationId,
      requestId: parsed.data.id,
    });
    if (!result.ok) return json({ ok: false, reason: result.reason }, 409);
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
