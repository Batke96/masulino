import {
  isAppError,
  isCalendarDate,
  parseWebsiteApplication,
  parseWebsiteBirthday,
  parseWebsiteKita,
} from "@masulino/contracts";
import {
  isTableArt,
  isTableMonth,
  offeredTableWindows,
  readBirthdayWindows,
  readFreeTables,
  readFreeTablesMonth,
  readPublicOpeningDays,
  storePublicApplication,
  storePublicBirthday,
  storePublicKita,
} from "@masulino/reservations";
import { defaultPreparationTasks, planSeating } from "@masulino/indoor-play";
import { env } from "../env";
import { json } from "../errors";
import { sendReadyMail } from "../outbox";
import { bearerMatches } from "../security";

async function deliverReadyMail(): Promise<void> {
  try {
    await sendReadyMail();
  } catch {
    // The booking is already stored. The daily cron retries the mail.
  }
}

function berlinToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function requireSiteKey(request: Request): Response | null {
  const key = env().MASULINO_SITE_KEY;
  if (!key) return json({ error: "unavailable" }, 503);
  if (!bearerMatches(request.headers.get("authorization"), key)) {
    return json({ error: "unauthorized" }, 401);
  }
  return null;
}

function idempotencyKey(request: Request): string | null {
  const raw = request.headers.get("idempotency-key")?.trim() ?? "";
  if (!raw) return null;
  if (raw.length < 8 || raw.length > 80) return null;
  return raw;
}

function declined(): Response {
  return json({ ok: false }, 400);
}

function unavailable(error: unknown): Response {
  if (isAppError(error) && error.code === "not_found") return json({ error: "unavailable" }, 503);
  if (isAppError(error) && error.code === "rate_limited") return json({ error: "rate_limited" }, 429);
  if (isAppError(error) && error.code === "idempotency_mismatch") {
    return json({ error: "idempotency_mismatch" }, 400);
  }
  if (isAppError(error) && error.code === "validation") return declined();
  throw error;
}

export async function handlePublicOpeningHours(request: Request): Promise<Response> {
  const auth = requireSiteKey(request);
  if (auth) return auth;
  const url = new URL(request.url);
  const from = url.searchParams.get("von") ?? "";
  const to = url.searchParams.get("bis") ?? "";
  try {
    const days = await readPublicOpeningDays({ from, to });
    return json({ days });
  } catch (error) {
    return unavailable(error);
  }
}

export async function handlePublicFreeTablesMonth(request: Request): Promise<Response> {
  const auth = requireSiteKey(request);
  if (auth) return auth;
  const url = new URL(request.url);
  const monat = url.searchParams.get("monat") ?? "";
  const art = url.searchParams.get("art") ?? "";
  if (!isTableMonth(monat) || !isTableArt(art)) return declined();
  try {
    return json(await readFreeTablesMonth({ monat, art, today: berlinToday() }));
  } catch (error) {
    return unavailable(error);
  }
}

export async function handlePublicFreeTables(request: Request): Promise<Response> {
  const auth = requireSiteKey(request);
  if (auth) return auth;
  const url = new URL(request.url);
  const datum = url.searchParams.get("datum") ?? "";
  const zeitfenster = url.searchParams.get("zeitfenster") ?? "";
  const today = berlinToday();
  if (!isCalendarDate(datum) || datum < today || !offeredTableWindows(datum).includes(zeitfenster)) {
    return declined();
  }
  try {
    return json(await readFreeTables({ datum, zeitfenster, today }));
  } catch (error) {
    return unavailable(error);
  }
}

export async function handlePublicBirthdayTimes(request: Request): Promise<Response> {
  const auth = requireSiteKey(request);
  if (auth) return auth;
  const url = new URL(request.url);
  const datum = url.searchParams.get("datum") ?? "";
  const kinder = Number(url.searchParams.get("kinder"));
  const kleinkinderRaw = url.searchParams.get("kleinkinder");
  const erwachseneRaw = url.searchParams.get("erwachsene");
  const kleinkinder = kleinkinderRaw === null ? undefined : Number(kleinkinderRaw);
  const erwachsene = erwachseneRaw === null ? undefined : Number(erwachseneRaw);
  const paket = url.searchParams.get("paket");
  if (paket !== "comfort" && paket !== "deluxe") return declined();
  if (kleinkinder !== undefined && (!Number.isInteger(kleinkinder) || kleinkinder < 0 || kleinkinder > 60)) return declined();
  if (erwachsene !== undefined && (!Number.isInteger(erwachsene) || erwachsene < 0 || erwachsene > 60)) return declined();
  try {
    const result = await readBirthdayWindows({
      datum,
      kinder,
      kleinkinder,
      erwachsene,
      paket,
      today: berlinToday(),
      planFloor: planSeating,
    });
    return json(result);
  } catch (error) {
    return unavailable(error);
  }
}

export async function handlePublicBirthdayIntake(request: Request): Promise<Response> {
  const auth = requireSiteKey(request);
  if (auth) return auth;
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return declined();
  }
  const parsed = parseWebsiteBirthday(payload, berlinToday());
  if (!parsed.ok) return declined();
  if (parsed.kind === "honeypot") return json({ ok: true, status: "angefragt", replayed: false });
  try {
    const result = await storePublicBirthday({
      booking: parsed.booking,
      idempotencyKey: idempotencyKey(request),
      planFloor: planSeating,
      preparationTasks: defaultPreparationTasks(),
    });
    if (!result.ok) {
      return json({ ok: false, error: "conflict", times: result.times }, 409);
    }
    if (result.status === "angenommen") await deliverReadyMail();
    return json({
      ok: true,
      status: result.status,
      replayed: result.replayed,
      ...(result.reference ? { reference: result.reference } : {}),
    });
  } catch (error) {
    return unavailable(error);
  }
}

export async function handlePublicKitaIntake(request: Request): Promise<Response> {
  const auth = requireSiteKey(request);
  if (auth) return auth;
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return declined();
  }
  const parsed = parseWebsiteKita(payload, berlinToday());
  if (!parsed.ok) return declined();
  if (parsed.kind === "honeypot") return json({ ok: true, status: "angefragt", replayed: false });
  try {
    const result = await storePublicKita({
      booking: parsed.booking,
      idempotencyKey: idempotencyKey(request),
      planFloor: planSeating,
      preparationTasks: defaultPreparationTasks(),
    });
    if (!result.ok) {
      return json({ ok: false, error: "conflict", times: result.times }, 409);
    }
    if (result.status === "angenommen") await deliverReadyMail();
    return json({
      ok: true,
      status: result.status,
      replayed: result.replayed,
      ...(result.reference ? { reference: result.reference } : {}),
    });
  } catch (error) {
    return unavailable(error);
  }
}

export async function handlePublicApplicationIntake(request: Request): Promise<Response> {
  const auth = requireSiteKey(request);
  if (auth) return auth;
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return declined();
  }
  const parsed = parseWebsiteApplication(payload);
  if (!parsed.ok) return declined();
  if (parsed.kind === "honeypot") return json({ ok: true, status: "eingegangen", replayed: false });
  try {
    const result = await storePublicApplication({
      application: parsed.application,
      idempotencyKey: idempotencyKey(request),
    });
    return json({ ok: true, status: result.status, replayed: result.replayed });
  } catch (error) {
    return unavailable(error);
  }
}
