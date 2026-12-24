import { randomUUID } from "node:crypto";
import {
  allowedActions,
  type ActorContext,
} from "@masulino/core";
import {
  cancelBookingSchema,
  createBookingSchema,
  isAppError,
} from "@masulino/contracts";
import { defaultPreparationTasks, planSeating } from "@masulino/indoor-play";
import {
  cancelReservation,
  createStaffBooking,
  dailyView,
  mailSendsByReservation,
  readBookedValueReport,
  readReservation,
  staffSlotAvailability,
  upcomingView,
  type MailSendBadge,
} from "@masulino/reservations";
import {
  listLocationAvailability,
  listPunches,
  readAvailability,
  readWeek,
} from "@masulino/workforce";
import { packagesFor } from "../queries";
import { describeRole, getStaffSession, resolveDefaultScope } from "../session";
import { errorResponse, json } from "../errors";
import { sendReadyMail } from "../outbox";

export type BookingViewModel = {
  id: string;
  time: string;
  name: string;
  detail: string;
  type: string;
  color: string;
  reference: string;
  status: string;
  version: number;
  packageName: string;
  childrenCount: number;
  toddlerCount: number;
  adultCount: number;
  honoreeFirstName: string;
  adultFlatRate: boolean;
  tables: string[];
  mails: MailSendBadge[];
};

function bookingColor(packageName: string, status: string): string {
  if (status === "requested") return "amber";
  if (/geburtstag/i.test(packageName)) return "violet";
  return "green";
}

function bookingType(packageName: string): string {
  if (/geburtstag/i.test(packageName)) return "Geburtstag";
  return "Gruppe";
}

function toBookingView(row: Awaited<ReturnType<typeof dailyView>>[number]): BookingViewModel {
  const tables = row.tables.length > 0 ? row.tables.join(", ") : "ohne Tisch";
  return {
    id: row.id,
    time: row.localTime,
    name: row.organizerName,
    detail: `${tables} · ${row.childrenCount} Kinder, ${row.adultCount} Erwachsene`,
    type: bookingType(row.packageName),
    color: bookingColor(row.packageName, row.status),
    reference: row.reference,
    status: row.status,
    version: row.version,
    packageName: row.packageName,
    childrenCount: row.childrenCount,
    toddlerCount: row.toddlerCount,
    adultCount: row.adultCount,
    honoreeFirstName: row.honoreeFirstName,
    adultFlatRate: row.adultFlatRate,
    tables: row.tables,
    mails: [],
  };
}

async function withBookingMails<T extends BookingViewModel>(
  actor: ActorContext,
  locationId: string,
  bookings: T[],
): Promise<T[]> {
  const mails = await mailSendsByReservation({
    actor,
    locationId,
    reservationIds: bookings.map((row) => row.id),
  });
  return bookings.map((row) => ({ ...row, mails: mails.get(row.id) ?? [] }));
}

function todayInTimezone(timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function mondayOf(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const utc = new Date(Date.UTC(y!, m! - 1, d!));
  const day = utc.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  utc.setUTCDate(utc.getUTCDate() + diff);
  return utc.toISOString().slice(0, 10);
}

async function scope(request: Request) {
  return resolveDefaultScope(request);
}

export async function handleWorkspaceBootstrap(request: Request): Promise<Response> {
  try {
    const resolved = await scope(request);
    const staff = await getStaffSession(request);
    const membership = staff?.memberships.find((item) => item.tenant_id === resolved.tenantId);
    const role = describeRole(resolved.actor.grants);
    const actions = allowedActions({ ...resolved.actor, locationId: resolved.locationId });
    return json({
      source: "live",
      tenantId: resolved.tenantId,
      tenantSlug: resolved.tenantSlug,
      tenantName: membership?.tenant_name ?? resolved.tenantSlug,
      locationId: resolved.locationId,
      locationSlug: resolved.locationSlug,
      locationName: resolved.locationName,
      timezone: resolved.timezone,
      localDate: todayInTimezone(resolved.timezone),
      allowedActions: actions,
      user: {
        name: staff?.user.name ?? "",
        email: staff?.user.email ?? "",
        roleKey: role.roleKey,
        roleLabel: role.roleLabel,
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleSection(
  request: Request,
  section: string,
): Promise<Response> {
  try {
    if (
      section === "tickets" ||
      section === "bistro" ||
      section === "agents" ||
      section === "assistant" ||
      section === "knowledge" ||
      section === "weather"
    ) {
      return json({ source: "fixture", section });
    }

    const resolved = await scope(request);
    const { actor, locationId, timezone } = resolved;
    const url = new URL(request.url);
    const localDate = url.searchParams.get("date") ?? todayInTimezone(timezone);

    switch (section) {
      case "bookings":
      case "birthdays": {
        const from = url.searchParams.get("from");
        if (from) {
          const upcoming = await upcomingView({ actor, locationId, fromDate: from });
          const bookings = upcoming.map((row) => ({ ...toBookingView(row), date: row.localDate }));
          const filtered =
            section === "birthdays"
              ? bookings.filter((item) => item.type === "Geburtstag")
              : bookings;
          return json({
            source: "live",
            section,
            fromDate: from,
            bookings: await withBookingMails(actor, locationId, filtered),
          });
        }
        const rows = await dailyView({ actor, locationId, localDate });
        const bookings = rows.filter((row) => row.status !== "cancelled").map(toBookingView);
        const filtered =
          section === "birthdays"
            ? bookings.filter((item) => item.type === "Geburtstag")
            : bookings;
        return json({
          source: "live",
          section,
          localDate,
          bookings: await withBookingMails(actor, locationId, filtered),
        });
      }
      case "team": {
        const weekStartsOn = mondayOf(localDate);
        const availability = await locationOrOwnAvailability(actor, locationId);
        const week = await ifForbidden(
          () => readWeek({ actor, locationId, weekStartsOn }),
          null,
        );
        const punches = await ifForbidden(() => listPunches(actor, locationId), []);
        return json({
          source: "live",
          section,
          weekStartsOn,
          availabilityScope: availability.scope,
          availability: availability.rows.map((row) => ({
            displayName: row.displayName,
            windows: row.windows,
          })),
          week: week
            ? {
                published: week.published
                  ? {
                      status: week.published.status,
                      shifts: week.published.shifts.map((shift) => ({
                        id: shift.id,
                        displayName: shift.displayName,
                        localDate: shift.localDate,
                        startMinute: shift.startMinute,
                        endMinute: shift.endMinute,
                      })),
                      warnings: week.published.warnings,
                    }
                  : null,
                draftCount: week.draft?.shifts.length ?? 0,
              }
            : null,
          punches: punches.slice(0, 12).map((punch) => ({
            id: punch.id,
            displayName: punch.displayName,
            kind: punch.kind,
            localDate: punch.localDate,
            localTime: punch.localTime,
          })),
        });
      }
      case "reports": {
        const fromDate = `${localDate.slice(0, 8)}01`;
        const report = await readBookedValueReport({
          actor,
          locationId,
          fromDate,
          toDate: localDate,
        });
        return json({
          source: "live",
          section,
          report,
          chart: "fixture",
        });
      }
      default:
        return json({ error: "not_found", details: "section" }, 404);
    }
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handlePackages(request: Request): Promise<Response> {
  try {
    const resolved = await scope(request);
    const packages = await packagesFor(resolved.actor, resolved.locationId);
    return json({ source: "live", packages });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleBookingAvailability(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const resolved = await scope(request);
    const children = url.searchParams.get("children");
    const adults = url.searchParams.get("adults");
    const result = await staffSlotAvailability({
      actor: resolved.actor,
      locationId: resolved.locationId,
      localDate: url.searchParams.get("date") ?? "",
      childrenCount: children === null ? Number.NaN : Number(children),
      adultCount: adults === null ? Number.NaN : Number(adults),
      packageId: url.searchParams.get("packageId") ?? "",
      planFloor: planSeating,
    });
    return json({ source: "live", closed: result.closed, slots: result.slots });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleCreateBooking(request: Request): Promise<Response> {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const resolved = await scope(request);
    const parsed = createBookingSchema.safeParse({
      locationId: body.locationId ?? resolved.locationId,
      idempotencyKey: body.idempotencyKey,
      localDate: body.localDate,
      localTime: body.localTime,
      childrenCount: Number(body.childrenCount),
      adultCount: Number(body.adultCount),
      packageId: body.packageId,
      organizerName: body.organizerName,
      organizerEmail: body.organizerEmail,
      organizerPhone: body.organizerPhone,
      honoreeFirstName: body.honoreeFirstName,
      sourceChannel: body.sourceChannel ?? "staff_walk_in",
      notes: body.notes ?? "",
      mode: body.mode === "request" ? "request" : "confirm",
    });
    if (!parsed.success) return json({ error: "validation", details: parsed.error.flatten() }, 400);

    const result = await createStaffBooking({
      actor: resolved.actor,
      input: parsed.data,
      correlationId: randomUUID(),
      planFloor: planSeating,
      preparationTasks: defaultPreparationTasks,
    });
    if (!result.ok) {
      return json(
        {
          error: "conflict",
          alternatives: result.alternatives.map(
            (slot) => `${slot.localTime} · ${slot.combinationName}`,
          ),
          suggestions: result.suggestions,
        },
        409,
      );
    }
    const detail = await readReservation({
      actor: resolved.actor,
      locationId: resolved.locationId,
      reservationId: result.booking.id,
    });
    try {
      await sendReadyMail();
    } catch {
      // The booking is already stored. The daily cron retries the mail.
    }
    return json({
      source: "live",
      replayed: result.replayed,
      booking: detail ? toBookingView(detail) : null,
      reference: result.booking.reference,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleCancelBooking(request: Request): Promise<Response> {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const resolved = await scope(request);
    const parsed = cancelBookingSchema.safeParse({
      reservationId: body.reservationId,
      expectedVersion: Number(body.expectedVersion),
    });
    if (!parsed.success) return json({ error: "validation" }, 400);
    await cancelReservation({
      actor: resolved.actor,
      reservationId: parsed.data.reservationId,
      expectedVersion: parsed.data.expectedVersion,
      correlationId: randomUUID(),
      planFloor: planSeating,
    });
    try {
      await sendReadyMail();
    } catch {
      // The cancellation is already stored. The daily cron retries the mail.
    }
    return json({ source: "live", ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}

async function ifForbidden<T>(work: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isAppError(error) && error.code === "forbidden") return fallback;
    throw error;
  }
}

async function locationOrOwnAvailability(
  actor: ActorContext,
  locationId: string,
): Promise<{
  scope: "location" | "self" | "none";
  rows: Awaited<ReturnType<typeof listLocationAvailability>>;
}> {
  try {
    return { scope: "location", rows: await listLocationAvailability(actor, locationId) };
  } catch (error) {
    if (!isAppError(error) || error.code !== "forbidden") throw error;
  }
  try {
    const own = await readAvailability(actor, locationId, actor.principalId);
    return { scope: "self", rows: own ? [own] : [] };
  } catch (error) {
    if (!isAppError(error) || error.code !== "forbidden") throw error;
    return { scope: "none", rows: [] };
  }
}

/** Kept for typed imports used by tests; not a public route helper. */
export type { ActorContext };
