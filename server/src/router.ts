import { drainOutbox } from "@masulino/core";
import { getAuth } from "./auth";
import { clearSyntheticAuthenticators } from "./mfa";
import { env } from "./env";
import { handleStaffSession } from "./session";
import { json } from "./errors";
import { handleCreateStaff, handleListStaff, handleRemoveStaff } from "./handlers/staff-accounts";
import {
  blockUntilPasswordChange,
  handleChangePassword,
  handleForgotPassword,
  handleResetPassword,
  handleResetStaffPassword,
} from "./handlers/passwords";
import { openDuringPasswordChange } from "./password-gate";
import {
  handleInviteStaff,
  handleItClosure,
  handleItCombination,
  handleItDirectory,
  handleItMailCreate,
  handleItMailPreview,
  handleItMailRemove,
  handleItMailSave,
  handleItMails,
  handleItPackage,
  handleItRecords,
  handleItReport,
  handleItResource,
  handleItVenue,
  handleRescheduleBooking,
  handleReservationContact,
  handleRestoreMembership,
  handleSuspendMembership,
} from "./handlers/it";
import {
  handleBookingAvailability,
  handleCancelBooking,
  handleCreateBooking,
  handlePackages,
  handleSection,
  handleWorkspaceBootstrap,
} from "./handlers/sections";
import { handleFeedback } from "./handlers/feedback";
import {
  handleInvitationAccept,
  handleInvitationPreview,
  handlePersonalEmployees,
  handlePersonalGet,
  handlePersonalInvite,
  handlePersonalPunches,
  handlePersonalRemove,
  handlePersonalRestore,
  handlePersonalRules,
  handlePersonalSave,
  handlePersonalShifts,
} from "./handlers/personal";
import {
  handlePostAssetPreview,
  handlePostAssetRemove,
  handlePostAssetSave,
  handlePostAssets,
  handlePostAttachment,
  handlePostCompose,
  handlePostDelete,
  handlePostFolderCreate,
  handlePostFolders,
  handlePostMessage,
  handlePostMessages,
  handlePostMove,
  handlePostSeen,
  handlePostPromoPreview,
  handlePostPromoSend,
  handlePostReply,
  handlePostSend,
  handlePostSignatureSave,
  handlePostTemplateRemove,
  handlePostTemplateSave,
} from "./handlers/post";
import { handlePosReport, handlePosSync } from "./handlers/pos";
import {
  handleAcceptOpenIntake,
  handleDeleteWebsiteRequest,
  handleListWebsiteRequests,
  handleMailSendPreview,
  handlePreviewIntake,
  handleReadIntakeSettings,
  handleSaveIntakeSettings,
  handleWebsiteDecision,
} from "./handlers/buchungen";
import {
  handlePublicApplicationIntake,
  handlePublicBirthdayIntake,
  handlePublicBirthdayTimes,
  handlePublicFreeTables,
  handlePublicFreeTablesMonth,
  handlePublicKitaIntake,
  handlePublicOpeningHours,
} from "./handlers/public-website";
import { handleGuestEditRead, handleGuestEditSave, handleGuestEditWindows } from "./handlers/guest-edit";
import { handleReservationSpan } from "./handlers/reservation-span";
import { freezeTomorrowFolder, readFolderFreeze, writeFolderFreeze } from "@masulino/reservations";
import { isCalendarDate } from "@masulino/contracts";
import { handleComposedOutbox } from "./outbox";
import { errorResponse } from "./errors";
import { resolveDefaultScope } from "./session";
import { bearerMatches } from "./security";

export async function route(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;

  if (pathname.startsWith("/api/auth") || pathname === "/api/session") {
    await clearSyntheticAuthenticators();
  }

  if (pathname.startsWith("/api/auth")) {
    return getAuth().handler(request);
  }

  if (!openDuringPasswordChange(pathname)) {
    const blocked = await blockUntilPasswordChange(request);
    if (blocked) return blocked;
  }

  if (pathname === "/api/health" && request.method === "GET") {
    return json({ ok: true, service: "masulino-api" });
  }

  if (pathname === "/api/cron/outbox" && (request.method === "GET" || request.method === "POST")) {
    const config = env();
    if (!bearerMatches(request.headers.get("authorization"), config.CRON_SECRET)) {
      return json({ error: "unauthorized" }, 401);
    }
    const result = await drainOutbox("node-cron", handleComposedOutbox);
    return json(result);
  }

  if (pathname === "/api/cron/tagesmappe" && (request.method === "GET" || request.method === "POST")) {
    const config = env();
    if (!bearerMatches(request.headers.get("authorization"), config.CRON_SECRET)) {
      return json({ error: "unauthorized" }, 401);
    }
    return json(await freezeTomorrowFolder());
  }

  if (pathname === "/api/tagesmappe" && request.method === "GET") {
    try {
      const localDate = new URL(request.url).searchParams.get("datum") ?? "";
      if (!isCalendarDate(localDate)) return json({ error: "validation" }, 400);
      const resolved = await resolveDefaultScope(request);
      const freeze = await readFolderFreeze({
        actor: resolved.actor,
        locationId: resolved.locationId,
        localDate,
      });
      return json({ source: "live", freeze });
    } catch (error) {
      return errorResponse(error);
    }
  }

  if (pathname === "/api/tagesmappe" && request.method === "POST") {
    try {
      const body: unknown = await request.json();
      const localDate = body && typeof body === "object" && "datum" in body ? String((body as { datum: unknown }).datum) : "";
      if (!isCalendarDate(localDate)) return json({ error: "validation" }, 400);
      const resolved = await resolveDefaultScope(request);
      const freeze = await writeFolderFreeze({
        actor: resolved.actor,
        locationId: resolved.locationId,
        localDate,
      });
      return json({ source: "live", freeze });
    } catch (error) {
      return errorResponse(error);
    }
  }

  if (pathname === "/api/session" && request.method === "GET") {
    return handleStaffSession(request);
  }

  if (pathname === "/api/staff/users" && request.method === "GET") {
    return handleListStaff(request);
  }

  if (pathname === "/api/staff/users" && request.method === "POST") {
    return handleCreateStaff(request);
  }

  if (pathname === "/api/staff/users/remove" && request.method === "POST") {
    return handleRemoveStaff(request);
  }

  if (pathname === "/api/staff/users/reset" && request.method === "POST") {
    return handleResetStaffPassword(request);
  }

  if (pathname === "/api/account/password" && request.method === "POST") {
    return handleChangePassword(request);
  }

  if (pathname === "/api/account/password/forgot" && request.method === "POST") {
    return handleForgotPassword(request);
  }

  if (pathname === "/api/account/password/reset" && request.method === "POST") {
    return handleResetPassword(request);
  }

  if (pathname === "/api/workspace" && request.method === "GET") {
    return handleWorkspaceBootstrap(request);
  }

  if (pathname === "/api/pos/report" && request.method === "GET") {
    return handlePosReport(request);
  }

  if (pathname === "/api/pos/sync" && request.method === "POST") {
    return handlePosSync(request);
  }

  if (pathname === "/api/reservations/span" && request.method === "GET") {
    return handleReservationSpan(request);
  }

  if (pathname.startsWith("/api/sections/") && request.method === "GET") {
    const section = pathname.slice("/api/sections/".length);
    return handleSection(request, section);
  }

  if (pathname === "/api/packages" && request.method === "GET") {
    return handlePackages(request);
  }

  if (pathname === "/api/public/oeffnungszeiten" && request.method === "GET") {
    return handlePublicOpeningHours(request);
  }

  if (pathname === "/api/public/tische/monat" && request.method === "GET") {
    return handlePublicFreeTablesMonth(request);
  }

  if (pathname === "/api/public/tische" && request.method === "GET") {
    return handlePublicFreeTables(request);
  }

  if (pathname === "/api/public/geburtstage/zeiten" && request.method === "GET") {
    return handlePublicBirthdayTimes(request);
  }

  if (pathname === "/api/public/geburtstage" && request.method === "POST") {
    return handlePublicBirthdayIntake(request);
  }

  if (pathname === "/api/public/kitas" && request.method === "POST") {
    return handlePublicKitaIntake(request);
  }

  if (pathname === "/api/public/bewerbungen" && request.method === "POST") {
    return handlePublicApplicationIntake(request);
  }

  if (pathname === "/api/public/buchung" && request.method === "GET") {
    return handleGuestEditRead(request);
  }

  if (pathname === "/api/public/buchung/zeiten" && request.method === "GET") {
    return handleGuestEditWindows(request);
  }

  if (pathname === "/api/public/buchung" && request.method === "POST") {
    return handleGuestEditSave(request);
  }

  if (pathname === "/api/buchungen" && request.method === "GET") {
    return handleListWebsiteRequests(request);
  }

  if (pathname === "/api/buchungen/mail" && request.method === "GET") {
    return handleMailSendPreview(request);
  }

  if (pathname === "/api/buchungen/annahme" && request.method === "GET") {
    return handleReadIntakeSettings(request);
  }

  if (pathname === "/api/buchungen/annahme" && request.method === "POST") {
    return handleSaveIntakeSettings(request);
  }

  if (pathname === "/api/buchungen/annahme/vorschau" && request.method === "GET") {
    return handlePreviewIntake(request);
  }

  if (pathname === "/api/buchungen/annahme/offene" && request.method === "POST") {
    return handleAcceptOpenIntake(request);
  }

  if (pathname === "/api/buchungen/bearbeitet" && request.method === "POST") {
    return handleWebsiteDecision(request, "bearbeitet");
  }

  if (pathname === "/api/buchungen/ablehnen" && request.method === "POST") {
    return handleWebsiteDecision(request, "ablehnen");
  }

  if (pathname === "/api/buchungen/annehmen" && request.method === "POST") {
    return handleWebsiteDecision(request, "annehmen");
  }

  if (pathname === "/api/buchungen/loeschen" && request.method === "POST") {
    return handleDeleteWebsiteRequest(request);
  }

  if (pathname === "/api/bookings/availability" && request.method === "GET") {
    return handleBookingAvailability(request);
  }

  if (pathname === "/api/bookings" && request.method === "POST") {
    return handleCreateBooking(request);
  }

  if (pathname === "/api/bookings/cancel" && request.method === "POST") {
    return handleCancelBooking(request);
  }

  if (pathname === "/api/bookings/reschedule" && request.method === "POST") {
    return handleRescheduleBooking(request);
  }

  if (pathname === "/api/bookings/contact" && request.method === "POST") {
    return handleReservationContact(request);
  }

  if (pathname === "/api/invitations" && request.method === "POST") {
    return handleInviteStaff(request);
  }

  if (pathname === "/api/invitations/preview" && request.method === "GET") {
    return handleInvitationPreview(request);
  }

  if (pathname === "/api/invitations/accept" && request.method === "POST") {
    return handleInvitationAccept(request);
  }

  if (pathname === "/api/personal" && request.method === "GET") {
    return handlePersonalGet(request);
  }

  if (pathname === "/api/personal/state" && request.method === "POST") {
    return handlePersonalSave(request);
  }

  if (pathname === "/api/personal/employees" && request.method === "POST") {
    return handlePersonalEmployees(request);
  }

  if (pathname === "/api/personal/employees/remove" && request.method === "POST") {
    return handlePersonalRemove(request);
  }

  if (pathname === "/api/personal/employees/invite" && request.method === "POST") {
    return handlePersonalInvite(request);
  }

  if (pathname === "/api/personal/rules" && request.method === "POST") {
    return handlePersonalRules(request);
  }

  if (pathname === "/api/personal/shifts" && request.method === "POST") {
    return handlePersonalShifts(request);
  }

  if (pathname === "/api/personal/punches" && request.method === "POST") {
    return handlePersonalPunches(request);
  }

  if (pathname === "/api/personal/restore" && request.method === "POST") {
    return handlePersonalRestore(request);
  }

  if (pathname === "/api/it/directory" && request.method === "GET") {
    return handleItDirectory(request);
  }

  if (pathname === "/api/it/memberships/suspend" && request.method === "POST") {
    return handleSuspendMembership(request);
  }

  if (pathname === "/api/it/memberships/restore" && request.method === "POST") {
    return handleRestoreMembership(request);
  }

  if (pathname === "/api/it/report" && request.method === "GET") {
    return handleItReport(request);
  }

  if (pathname === "/api/it/records" && request.method === "GET") {
    return handleItRecords(request);
  }

  if (pathname === "/api/it/packages" && request.method === "POST") {
    return handleItPackage(request);
  }

  if (pathname === "/api/it/resources" && request.method === "POST") {
    return handleItResource(request);
  }

  if (pathname === "/api/it/combinations" && request.method === "POST") {
    return handleItCombination(request);
  }

  if (pathname === "/api/it/closures" && request.method === "POST") {
    return handleItClosure(request);
  }

  if (pathname === "/api/it/venue" && request.method === "POST") {
    return handleItVenue(request);
  }

  if (pathname === "/api/it/mails" && request.method === "GET") {
    return handleItMails(request);
  }

  if (pathname === "/api/it/mails/preview" && request.method === "GET") {
    return handleItMailPreview(request);
  }

  if (pathname === "/api/it/mails" && request.method === "PUT") {
    return handleItMailSave(request);
  }

  if (pathname === "/api/it/mails" && request.method === "POST") {
    return handleItMailCreate(request);
  }

  if (pathname === "/api/it/mails" && request.method === "DELETE") {
    return handleItMailRemove(request);
  }

  if (pathname === "/api/post/folders" && request.method === "GET") {
    return handlePostFolders(request);
  }

  if (pathname === "/api/post/folders" && request.method === "POST") {
    return handlePostFolderCreate(request);
  }

  if (pathname === "/api/post/messages" && request.method === "GET") {
    return handlePostMessages(request);
  }

  const postMessage = pathname.match(/^\/api\/post\/messages\/(\d+)$/);
  if (postMessage && request.method === "GET") {
    return handlePostMessage(request, postMessage[1] ?? "");
  }
  if (postMessage && request.method === "POST") {
    return handlePostMove(request, postMessage[1] ?? "");
  }

  const postSeen = pathname.match(/^\/api\/post\/messages\/(\d+)\/seen$/);
  if (postSeen && request.method === "POST") {
    return handlePostSeen(request, postSeen[1] ?? "");
  }

  const postDelete = pathname.match(/^\/api\/post\/messages\/(\d+)\/delete$/);
  if (postDelete && request.method === "POST") {
    return handlePostDelete(request, postDelete[1] ?? "");
  }

  const postReply = pathname.match(/^\/api\/post\/messages\/(\d+)\/reply$/);
  if (postReply && request.method === "POST") {
    return handlePostReply(request, postReply[1] ?? "");
  }

  const postAttachment = pathname.match(/^\/api\/post\/messages\/(\d+)\/attachments\/(\d+)$/);
  if (postAttachment && request.method === "GET") {
    return handlePostAttachment(request, postAttachment[1] ?? "", postAttachment[2] ?? "");
  }

  if (pathname === "/api/post/send" && request.method === "POST") {
    return handlePostSend(request);
  }

  if (pathname === "/api/post/compose" && request.method === "GET") {
    return handlePostCompose(request);
  }

  if (pathname === "/api/post/signature" && request.method === "PUT") {
    return handlePostSignatureSave(request);
  }

  if (pathname === "/api/post/templates" && request.method === "PUT") {
    return handlePostTemplateSave(request);
  }

  if (pathname === "/api/post/templates" && request.method === "DELETE") {
    return handlePostTemplateRemove(request);
  }

  if (pathname === "/api/post/promo" && request.method === "GET") {
    return handlePostPromoPreview(request);
  }

  if (pathname === "/api/post/promo" && request.method === "POST") {
    return handlePostPromoSend(request);
  }

  if (pathname === "/api/post/assets" && request.method === "GET") {
    return handlePostAssets(request);
  }

  if (pathname === "/api/post/assets" && request.method === "PUT") {
    return handlePostAssetSave(request);
  }

  if (pathname === "/api/post/assets" && request.method === "DELETE") {
    return handlePostAssetRemove(request);
  }

  const postAsset = pathname.match(/^\/api\/post\/assets\/([0-9a-f-]{36})$/);
  if (postAsset && request.method === "GET") {
    return handlePostAssetPreview(request, postAsset[1] ?? "");
  }

  if (pathname === "/api/feedback" && request.method === "POST") {
    return handleFeedback(request);
  }

  return json({ error: "not_found" }, 404);
}
