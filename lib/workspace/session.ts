import type { StaffCapabilities } from "./capabilities";
import { forgetCached } from "./read-cache";

export type StaffSession =
  | { authenticated: false }
  | {
      authenticated: true;
      source?: "session" | "dev";
      access: "none" | "mfa_enroll" | "password_change";
      user: { name: string; email: string };
    }
  | {
      authenticated: true;
      source?: "session" | "dev";
      access: "active";
      user: { name: string; email: string };
      roleKey: string;
      roleLabel: string;
      tenantName: string;
      locationName: string | null;
      localDate: string | null;
      capabilities?: StaffCapabilities;
    };

async function readJson<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchStaffSession(): Promise<StaffSession> {
  try {
    const response = await fetch("/api/session", {
      credentials: "include",
      headers: { accept: "application/json" },
    });
    const data = await readJson<StaffSession>(response);
    if (data && "authenticated" in data && data.authenticated) return data;
    return { authenticated: false };
  } catch {
    return { authenticated: false };
  }
}

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ ok: true } | { ok: false; details: string }> {
  try {
    const response = await fetch("/api/account/password", {
      method: "POST",
      credentials: "include",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const body = await readJson<{ details?: unknown }>(response);
    if (!response.ok) {
      return { ok: false, details: typeof body?.details === "string" ? body.details : "generic" };
    }
    return { ok: true };
  } catch {
    return { ok: false, details: "offline" };
  }
}

export async function requestPasswordReset(email: string): Promise<{ ok: true } | { ok: false }> {
  try {
    const response = await fetch("/api/account/password/forgot", {
      method: "POST",
      credentials: "include",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ email }),
    });
    if (!response.ok) return { ok: false };
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export async function completePasswordReset(
  token: string,
  password: string,
): Promise<{ ok: true } | { ok: false; details: string }> {
  try {
    const response = await fetch("/api/account/password/reset", {
      method: "POST",
      credentials: "include",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ token, password }),
    });
    const body = await readJson<{ details?: unknown }>(response);
    if (!response.ok) {
      return { ok: false, details: typeof body?.details === "string" ? body.details : "generic" };
    }
    return { ok: true };
  } catch {
    return { ok: false, details: "offline" };
  }
}

export async function fetchInvitationPreview(token: string): Promise<{ email: string } | null> {
  try {
    const response = await fetch(`/api/invitations/preview?token=${encodeURIComponent(token)}`, {
      credentials: "include",
      headers: { accept: "application/json" },
    });
    if (!response.ok) return null;
    const body = await readJson<{ email?: string }>(response);
    return body?.email ? { email: body.email } : null;
  } catch {
    return null;
  }
}

export async function acceptStaffInvitation(
  token: string,
  name: string,
  password: string,
): Promise<{ ok: true } | { ok: false; details: string }> {
  try {
    const response = await fetch("/api/invitations/accept", {
      method: "POST",
      credentials: "include",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ token, name, password }),
    });
    const body = await readJson<{ details?: unknown; error?: string }>(response);
    if (!response.ok) {
      return { ok: false, details: typeof body?.details === "string" ? body.details : body?.error ?? "generic" };
    }
    return { ok: true };
  } catch {
    return { ok: false, details: "offline" };
  }
}

export function passwordChangeMessage(details: string): string {
  if (details === "password_rejected") return "Das bisherige Passwort stimmt nicht.";
  if (details === "password_length") return "Das neue Passwort braucht mindestens 12 Zeichen.";
  if (details === "reset_invalid") return "Der Link ist ungültig oder abgelaufen.";
  if (details === "offline") return "Der Anmeldedienst ist nicht erreichbar.";
  return "Das hat nicht geklappt. Bitte erneut versuchen.";
}

export async function signInStaff(
  email: string,
  password: string,
): Promise<{ ok: true; twoFactorRedirect: boolean } | { ok: false; offline?: boolean }> {
  forgetCached();
  try {
    const response = await fetch("/api/auth/sign-in/email", {
      method: "POST",
      credentials: "include",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await readJson<{ twoFactorRedirect?: boolean }>(response);
    if (!response.ok) return { ok: false };
    return { ok: true, twoFactorRedirect: data?.twoFactorRedirect === true };
  } catch {
    return { ok: false, offline: true };
  }
}

export async function verifyStaffTotp(
  code: string,
): Promise<{ ok: true } | { ok: false }> {
  try {
    const response = await fetch("/api/auth/two-factor/verify-totp", {
      method: "POST",
      credentials: "include",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    if (!response.ok) return { ok: false };
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export async function verifyStaffBackupCode(
  code: string,
): Promise<{ ok: true } | { ok: false }> {
  try {
    const response = await fetch("/api/auth/two-factor/verify-backup-code", {
      method: "POST",
      credentials: "include",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ code, disableSession: false }),
    });
    if (!response.ok) return { ok: false };
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export async function enableStaffTotp(
  password: string,
): Promise<{ ok: true; totpURI: string; backupCodes: string[] } | { ok: false }> {
  try {
    const response = await fetch("/api/auth/two-factor/enable", {
      method: "POST",
      credentials: "include",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ password, method: "totp" }),
    });
    const data = await readJson<{ totpURI?: string; backupCodes?: string[] }>(response);
    if (!response.ok || !data?.totpURI || !data.backupCodes) return { ok: false };
    return { ok: true, totpURI: data.totpURI, backupCodes: data.backupCodes };
  } catch {
    return { ok: false };
  }
}

export async function signOutStaff(): Promise<void> {
  forgetCached();
  await fetch("/api/auth/sign-out", {
    method: "POST",
    credentials: "include",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: "{}",
  }).catch(() => undefined);
}

export function formatStaffDate(localDate: string): string {
  const [year, month, day] = localDate.split("-").map(Number);
  if (!year || !month || !day) return localDate;
  return new Intl.DateTimeFormat("de-DE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
    .format(new Date(Date.UTC(year, month - 1, day, 12)))
    .toLocaleUpperCase("de-DE");
}
