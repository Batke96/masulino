import { randomUUID } from "node:crypto";
import { isAppError, isCalendarDate } from "@masulino/contracts";
import { planSeating } from "@masulino/indoor-play";
import { readGuestEdit, readGuestEditWindows, saveGuestEdit } from "@masulino/reservations";
import { json } from "../errors";
import { sendReadyMail } from "../outbox";

function tokenOf(request: Request): string {
  return new URL(request.url).searchParams.get("token")?.trim() ?? "";
}

function fail(error: unknown): Response {
  if (isAppError(error) && error.code === "not_found") return json({ error: "not_found" }, 404);
  if (isAppError(error) && error.code === "stale") return json({ error: "stale" }, 409);
  if (isAppError(error) && error.code === "conflict") {
    return json({ error: "conflict", reason: error.message === "guest_cutoff" ? "Änderungen sind nur bis 15:00 Uhr am Vortag möglich." : "Für diese Angaben ist kein Tisch frei." }, 409);
  }
  if (isAppError(error) && error.code === "validation") return json({ error: "validation" }, 400);
  throw error;
}

export async function handleGuestEditRead(request: Request): Promise<Response> {
  const token = tokenOf(request);
  if (token.length < 16) return json({ error: "not_found" }, 404);
  try {
    return json(await readGuestEdit(token));
  } catch (error) {
    return fail(error);
  }
}

export async function handleGuestEditWindows(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const token = url.searchParams.get("token")?.trim() ?? "";
  const datum = url.searchParams.get("datum") ?? "";
  const kinder = Number(url.searchParams.get("kinder"));
  const kleinkinder = Number(url.searchParams.get("kleinkinder") ?? "0");
  const erwachsene = Number(url.searchParams.get("erwachsene") ?? "0");
  const paket = url.searchParams.get("paket");
  if (token.length < 16 || !isCalendarDate(datum) || (paket !== "comfort" && paket !== "deluxe")) {
    return json({ error: "validation" }, 400);
  }
  if (![kinder, kleinkinder, erwachsene].every((value) => Number.isInteger(value) && value >= 0 && value <= 60)) {
    return json({ error: "validation" }, 400);
  }
  try {
    return json(
      await readGuestEditWindows({
        token,
        datum,
        kinder,
        kleinkinder,
        erwachsene,
        paket,
        planFloor: planSeating,
      }),
    );
  } catch (error) {
    return fail(error);
  }
}

export async function handleGuestEditSave(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "validation" }, 400);
  }
  if (!body || typeof body !== "object") return json({ error: "validation" }, 400);
  const input = body as Record<string, unknown>;
  const token = typeof input.token === "string" ? input.token.trim() : "";
  const paket = input.paket;
  if (
    token.length < 16 ||
    typeof input.expectedVersion !== "number" ||
    typeof input.localDate !== "string" ||
    typeof input.zeitfenster !== "string" ||
    typeof input.childrenCount !== "number" ||
    typeof input.toddlerCount !== "number" ||
    typeof input.adultCount !== "number" ||
    (paket !== "comfort" && paket !== "deluxe") ||
    typeof input.adultFlatRate !== "boolean"
  ) {
    return json({ error: "validation" }, 400);
  }
  try {
    const saved = await saveGuestEdit({
      token,
      expectedVersion: input.expectedVersion,
      localDate: input.localDate,
      zeitfenster: input.zeitfenster,
      childrenCount: input.childrenCount,
      toddlerCount: input.toddlerCount,
      adultCount: input.adultCount,
      paket,
      adultFlatRate: input.adultFlatRate,
      planFloor: planSeating,
      correlationId: randomUUID(),
    });
    try {
      await sendReadyMail();
    } catch {
      // The change is stored. The cron retries the mail.
    }
    return json(saved);
  } catch (error) {
    return fail(error);
  }
}
