import { randomUUID } from "node:crypto";
import { isCalendarDate, websiteRequestDecisionSchema } from "@masulino/contracts";
import { defaultPreparationTasks, planSeating } from "@masulino/indoor-play";
import {
  acceptWebsiteRequest,
  deleteWebsiteRequest,
  listWebsiteRequests,
  rejectWebsiteRequest,
  reviewWebsiteRequest,
} from "@masulino/reservations";
import { errorResponse, json } from "../errors";
import { sendReadyMail } from "../outbox";
import { resolveDefaultScope } from "../session";

async function deliverReadyMail(): Promise<void> {
  try {
    await sendReadyMail();
  } catch {
    // The booking is already stored. The daily cron retries the mail.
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
