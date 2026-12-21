"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { JellyButton } from "@/components/ui/jelly-button";
import type { StaffCapabilities } from "@/lib/workspace/capabilities";
import { enableWorkspace } from "@/lib/workspace/client";
import {
  changeOwnPassword,
  acceptStaffInvitation,
  completePasswordReset,
  enableStaffTotp,
  fetchInvitationPreview,
  fetchStaffSession,
  formatStaffDate,
  passwordChangeMessage,
  requestPasswordReset,
  signInStaff,
  signOutStaff,
  verifyStaffBackupCode,
  verifyStaffTotp,
  type StaffSession,
} from "@/lib/workspace/session";

export type StaffIdentity = {
  name: string;
  firstName: string;
  email: string;
  roleLabel: string;
  tenantName: string;
  locationName: string;
  dateLabel: string;
  capabilities: StaffCapabilities;
  signOut: () => void;
};

const StaffIdentityContext = createContext<StaffIdentity | null>(null);

export function useStaffIdentity(): StaffIdentity | null {
  return useContext(StaffIdentityContext);
}

function wantsWorkspace(): boolean {
  const env = import.meta.env as unknown as Record<string, string | undefined>;
  return env.VITE_MASULINO_FIXTURES !== "1";
}

const noCapabilities: StaffCapabilities = {
  bookings: false,
  createBooking: false,
  families: false,
  team: false,
  reports: false,
  campaigns: false,
  portal: false,
  agents: false,
  it: false,
  accounts: false,
  operations: false,
};

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

function toIdentity(session: Extract<StaffSession, { access: "active" }>, signOut: () => void): StaffIdentity {
  return {
    name: session.user.name,
    firstName: firstName(session.user.name),
    email: session.user.email,
    roleLabel: session.roleLabel,
    tenantName: session.tenantName,
    locationName: session.locationName ?? session.tenantName,
    dateLabel: session.localDate ? formatStaffDate(session.localDate) : "",
    capabilities: session.capabilities ?? noCapabilities,
    signOut,
  };
}

type Gate = "checking" | "login" | "denied" | "mfa_enroll" | "mfa_challenge" | "password_change" | "forgot" | "reset" | "invite" | "app";

function passwordToken(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("passwort") ?? "";
}

function inviteToken(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("einladung") ?? "";
}

function totpSecret(uri: string): string {
  try {
    return new URL(uri).searchParams.get("secret") ?? "";
  } catch {
    return "";
  }
}

export function StaffAccess({ children }: { children: ReactNode }) {
  const [access, setAccess] = useState<Gate>(wantsWorkspace() ? "checking" : "app");
  const [identity, setIdentity] = useState<StaffIdentity | null>(null);
  const [error, setError] = useState<"none" | "invalid" | "offline" | "code">("none");
  const [pending, setPending] = useState(false);
  const [totpUri, setTotpUri] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [formError, setFormError] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");

  function signOut() {
    void signOutStaff().then(() => {
      setIdentity(null);
      setAccess("login");
    });
  }

  async function applySession(session: StaffSession) {
    if (!session.authenticated || session.source === "dev") {
      setIdentity(null);
      if (inviteToken()) {
        setAccess("invite");
        return;
      }
      setAccess(passwordToken() ? "reset" : "login");
      return;
    }
    if (session.access === "none") {
      setAccess("denied");
      return;
    }
    if (session.access === "password_change") {
      setIdentity(null);
      setAccess("password_change");
      return;
    }
    if (session.access === "mfa_enroll") {
      setIdentity(null);
      setAccess("mfa_enroll");
      return;
    }
    if (session.access !== "active") {
      setAccess("denied");
      return;
    }
    setIdentity(toIdentity(session, signOut));
    setAccess("app");
  }

  useEffect(() => {
    if (!wantsWorkspace()) return;
    let cancelled = false;
    void fetchStaffSession().then((session) => {
      if (cancelled) return;
      if (inviteToken()) {
        void fetchInvitationPreview(inviteToken()).then((preview) => {
          if (cancelled) return;
          if (!preview) {
            setNotice("Die Einladung ist ungültig oder abgelaufen.");
            void applySession(session);
            return;
          }
          setInviteEmail(preview.email);
          setAccess("invite");
        });
        return;
      }
      void applySession(session);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (access === "app") {
    if (identity) enableWorkspace();
    return <StaffIdentityContext.Provider value={identity}>{children}</StaffIdentityContext.Provider>;
  }

  return (
    <main className="staff-gate">
      <section className="surface staff-gate-card">
        <p className="eyebrow">MASULINO</p>
        {access === "checking" ? <h1 aria-live="polite">Anmeldung wird geprüft.</h1> : null}
        {access === "denied" ? (
          <>
            <h1>Kein Zugriff</h1>
            <p>Für dieses Konto ist kein aktiver Betrieb freigeschaltet.</p>
            <JellyButton variant="soft" type="button" onClick={signOut}>Abmelden</JellyButton>
          </>
        ) : null}
        {access === "login" ? (
          <>
            <h1>Anmeldung</h1>
            <p>Zugang nur für eingerichtete Konten. Es gibt kein öffentliches Konto.</p>
            {error === "invalid" ? <p className="staff-gate-error" role="alert">Anmeldung fehlgeschlagen. Bitte Angaben prüfen.</p> : null}
            {error === "offline" ? <p className="staff-gate-error" role="alert">Der Anmeldedienst ist nicht erreichbar. Postgres und die API müssen laufen.</p> : null}
            <form
              className="staff-gate-form"
              onSubmit={async (event) => {
                event.preventDefault();
                setPending(true);
                setError("none");
                const data = new FormData(event.currentTarget);
                const result = await signInStaff(
                  String(data.get("email") ?? ""),
                  String(data.get("password") ?? ""),
                );
                setPending(false);
                if (!result.ok) {
                  setError(result.offline ? "offline" : "invalid");
                  return;
                }
                if (result.twoFactorRedirect) {
                  setAccess("mfa_challenge");
                  return;
                }
                await applySession(await fetchStaffSession());
              }}
            >
              <label className="field-label">E-Mail<input name="email" type="email" autoComplete="username" required /></label>
              <label className="field-label">Passwort<input name="password" type="password" autoComplete="current-password" required /></label>
              <JellyButton className="full-width" variant="dark" type="submit" disabled={pending}>
                {pending ? "Wird geprüft …" : "Anmelden"}
              </JellyButton>
            </form>
            {notice ? <p role="status">{notice}</p> : null}
            <JellyButton variant="soft" type="button" onClick={() => { setError("none"); setAccess("forgot"); }}>
              Passwort vergessen
            </JellyButton>
            <details className="staff-gate-hint">
              <summary>Lokaler Entwicklerzugang</summary>
              <p>user@example.test · password</p>
              <p>Dieses Konto sieht jeden Bereich.</p>
            </details>
          </>
        ) : null}
        {access === "password_change" ? (
          <PasswordGateForm
            title="Neues Passwort"
            lead="Lege ein eigenes Passwort fest, bevor der Arbeitsplatz aufgeht."
            pending={pending}
            error={formError}
            onSubmit={async (currentPassword, newPassword) => {
              setPending(true);
              setFormError("");
              const result = await changeOwnPassword(currentPassword, newPassword);
              setPending(false);
              if (!result.ok) {
                setFormError(passwordChangeMessage(result.details));
                return;
              }
              await applySession(await fetchStaffSession());
            }}
            onCancel={signOut}
          />
        ) : null}
        {access === "forgot" ? (
          <ForgotPasswordForm
            pending={pending}
            error={formError}
            onSubmit={async (email) => {
              setPending(true);
              setFormError("");
              const result = await requestPasswordReset(email);
              setPending(false);
              if (!result.ok) {
                setFormError(passwordChangeMessage("offline"));
                return;
              }
              setNotice("Wenn ein Konto mit dieser Adresse besteht, geht ein Link hinaus. Er gilt 30 Minuten.");
              setAccess("login");
            }}
            onCancel={() => setAccess("login")}
          />
        ) : null}
        {access === "invite" ? (
          <InviteAcceptForm
            email={inviteEmail}
            pending={pending}
            error={formError}
            onSubmit={async (name, password) => {
              setPending(true);
              setFormError("");
              const result = await acceptStaffInvitation(inviteToken(), name, password);
              setPending(false);
              if (!result.ok) {
                setFormError(result.details === "email_taken" ? "Für diese E-Mail besteht schon ein Konto. Bitte anmelden." : passwordChangeMessage(result.details === "invitation" ? "reset_invalid" : result.details));
                return;
              }
              const url = new URL(window.location.href);
              url.searchParams.delete("einladung");
              window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
              setNotice("Das Konto ist angelegt. Du kannst dich anmelden.");
              setAccess("login");
            }}
            onCancel={() => setAccess("login")}
          />
        ) : null}
        {access === "reset" ? (
          <ResetPasswordForm
            pending={pending}
            error={formError}
            onSubmit={async (password) => {
              setPending(true);
              setFormError("");
              const result = await completePasswordReset(passwordToken(), password);
              setPending(false);
              if (!result.ok) {
                setFormError(passwordChangeMessage(result.details));
                return;
              }
              const url = new URL(window.location.href);
              url.searchParams.delete("passwort");
              window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
              setNotice("Das Passwort ist geändert. Du kannst dich anmelden.");
              setAccess("login");
            }}
            onCancel={() => setAccess("login")}
          />
        ) : null}
        {access === "mfa_challenge" ? (
          <MfaCodeForm
            title="Zweiter Faktor"
            lead="Gib den Code aus deiner Authenticator-App ein. Ein Wiederherstellungscode gilt einmal."
            pending={pending}
            error={error === "code"}
            onTotp={async (code) => {
              setPending(true);
              setError("none");
              const result = await verifyStaffTotp(code);
              setPending(false);
              if (!result.ok) {
                setError("code");
                return;
              }
              await applySession(await fetchStaffSession());
            }}
            onBackup={async (code) => {
              setPending(true);
              setError("none");
              const result = await verifyStaffBackupCode(code);
              setPending(false);
              if (!result.ok) {
                setError("code");
                return;
              }
              await applySession(await fetchStaffSession());
            }}
            onCancel={signOut}
          />
        ) : null}
        {access === "mfa_enroll" ? (
          <MfaEnroll
            pending={pending}
            error={error}
            totpUri={totpUri}
            backupCodes={backupCodes}
            onEnable={async (password) => {
              setPending(true);
              setError("none");
              const result = await enableStaffTotp(password);
              setPending(false);
              if (!result.ok) {
                setError("invalid");
                return;
              }
              setTotpUri(result.totpURI);
              setBackupCodes(result.backupCodes);
            }}
            onVerify={async (code) => {
              setPending(true);
              setError("none");
              const result = await verifyStaffTotp(code);
              setPending(false);
              if (!result.ok) {
                setError("code");
                return;
              }
              setBackupCodes([]);
              setTotpUri("");
              await applySession(await fetchStaffSession());
            }}
            onCancel={signOut}
          />
        ) : null}
      </section>
    </main>
  );
}

function MfaCodeForm({
  title,
  lead,
  pending,
  error,
  onTotp,
  onBackup,
  onCancel,
}: {
  title: string;
  lead: string;
  pending: boolean;
  error: boolean;
  onTotp: (code: string) => Promise<void>;
  onBackup: (code: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [backup, setBackup] = useState(false);
  return (
    <>
      <h1>{title}</h1>
      <p>{lead}</p>
      {error ? <p className="staff-gate-error" role="alert">Der Code ist ungültig oder abgelaufen.</p> : null}
      <form
        className="staff-gate-form"
        onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const code = String(data.get("code") ?? "").trim();
          if (!code) return;
          if (backup) await onBackup(code);
          else await onTotp(code);
        }}
      >
        <label className="field-label">
          {backup ? "Wiederherstellungscode" : "Code"}
          <input name="code" inputMode={backup ? "text" : "numeric"} autoComplete="one-time-code" required />
        </label>
        <JellyButton className="full-width" variant="dark" type="submit" disabled={pending}>
          {pending ? "Wird geprüft …" : "Bestätigen"}
        </JellyButton>
      </form>
      <JellyButton variant="soft" type="button" onClick={() => setBackup((value) => !value)}>
        {backup ? "Authenticator-Code verwenden" : "Wiederherstellungscode verwenden"}
      </JellyButton>
      <JellyButton variant="soft" type="button" onClick={onCancel}>Abmelden</JellyButton>
    </>
  );
}

function MfaEnroll({
  pending,
  error,
  totpUri,
  backupCodes,
  onEnable,
  onVerify,
  onCancel,
}: {
  pending: boolean;
  error: "none" | "invalid" | "offline" | "code";
  totpUri: string;
  backupCodes: string[];
  onEnable: (password: string) => Promise<void>;
  onVerify: (code: string) => Promise<void>;
  onCancel: () => void;
}) {
  const secret = totpSecret(totpUri);
  return (
    <>
      <h1>Zwei-Faktor einrichten</h1>
      <p>Für Inhaber und IT ist ein zweiter Faktor erforderlich, bevor der Betrieb zugänglich ist.</p>
      {error === "invalid" ? <p className="staff-gate-error" role="alert">Das Passwort stimmt nicht.</p> : null}
      {error === "code" ? <p className="staff-gate-error" role="alert">Der Code ist ungültig. Prüfe die Uhrzeit des Geräts.</p> : null}
      {secret ? (
        <>
          <p>Trag dieses Geheimnis in eine Authenticator-App ein. Es wird nur hier angezeigt.</p>
          <p className="staff-gate-secret">{secret}</p>
          <p>Speichere die Wiederherstellungscodes jetzt. Jeder Code gilt einmal. Es gibt keinen anderen Wiederherstellungsweg.</p>
          <pre className="staff-gate-codes">{backupCodes.join("\n")}</pre>
          <form
            className="staff-gate-form"
            onSubmit={async (event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              await onVerify(String(data.get("code") ?? "").trim());
            }}
          >
            <label className="field-label">Code aus der App<input name="code" inputMode="numeric" autoComplete="one-time-code" required /></label>
            <JellyButton className="full-width" variant="dark" type="submit" disabled={pending}>Bestätigen</JellyButton>
          </form>
        </>
      ) : (
        <form
          className="staff-gate-form"
          onSubmit={async (event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            await onEnable(String(data.get("password") ?? ""));
          }}
        >
          <label className="field-label">Passwort zur Bestätigung<input name="password" type="password" autoComplete="current-password" required /></label>
          <JellyButton className="full-width" variant="dark" type="submit" disabled={pending}>Geheimnis erzeugen</JellyButton>
        </form>
      )}
      <JellyButton variant="soft" type="button" onClick={onCancel}>Abmelden</JellyButton>
    </>
  );
}

function PasswordGateForm({
  title,
  lead,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  title: string;
  lead: string;
  pending: boolean;
  error: string;
  onSubmit: (currentPassword: string, newPassword: string) => Promise<void>;
  onCancel: () => void;
}) {
  return (
    <>
      <h1>{title}</h1>
      <p>{lead}</p>
      {error ? <p className="staff-gate-error" role="alert">{error}</p> : null}
      <form
        className="staff-gate-form"
        onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          await onSubmit(String(data.get("current") ?? ""), String(data.get("next") ?? ""));
        }}
      >
        <label className="field-label">Bisheriges Passwort<input name="current" type="password" autoComplete="current-password" required /></label>
        <label className="field-label">Neues Passwort<input name="next" type="password" minLength={12} maxLength={200} autoComplete="new-password" required /></label>
        <JellyButton className="full-width" variant="dark" type="submit" disabled={pending}>
          {pending ? "Wird gespeichert …" : "Passwort festlegen"}
        </JellyButton>
      </form>
      <JellyButton variant="soft" type="button" onClick={onCancel}>Abmelden</JellyButton>
    </>
  );
}

function ForgotPasswordForm({
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  pending: boolean;
  error: string;
  onSubmit: (email: string) => Promise<void>;
  onCancel: () => void;
}) {
  return (
    <>
      <h1>Passwort vergessen</h1>
      <p>Gib die E-Mail des Kontos ein.</p>
      {error ? <p className="staff-gate-error" role="alert">{error}</p> : null}
      <form
        className="staff-gate-form"
        onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          await onSubmit(String(data.get("email") ?? ""));
        }}
      >
        <label className="field-label">E-Mail<input name="email" type="email" autoComplete="username" required /></label>
        <JellyButton className="full-width" variant="dark" type="submit" disabled={pending}>
          {pending ? "Wird geprüft …" : "Link anfordern"}
        </JellyButton>
      </form>
      <JellyButton variant="soft" type="button" onClick={onCancel}>Zur Anmeldung</JellyButton>
    </>
  );
}

function InviteAcceptForm({
  email,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  email: string;
  pending: boolean;
  error: string;
  onSubmit: (name: string, password: string) => Promise<void>;
  onCancel: () => void;
}) {
  return (
    <>
      <h1>Einladung annehmen</h1>
      <p>Lege deinen Namen und ein Passwort fest. Die E-Mail kommt aus der Einladung.</p>
      {error ? <p className="staff-gate-error" role="alert">{error}</p> : null}
      <form
        className="staff-gate-form"
        onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          await onSubmit(String(data.get("name") ?? ""), String(data.get("password") ?? ""));
        }}
      >
        <label className="field-label">E-Mail<input name="email" type="email" value={email} readOnly /></label>
        <label className="field-label">Name<input name="name" type="text" autoComplete="name" required /></label>
        <label className="field-label">Passwort<input name="password" type="password" minLength={12} maxLength={200} autoComplete="new-password" required /></label>
        <JellyButton className="full-width" variant="dark" type="submit" disabled={pending}>
          {pending ? "Wird gespeichert …" : "Konto anlegen"}
        </JellyButton>
      </form>
      <JellyButton variant="soft" type="button" onClick={onCancel}>Zur Anmeldung</JellyButton>
    </>
  );
}

function ResetPasswordForm({
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  pending: boolean;
  error: string;
  onSubmit: (password: string) => Promise<void>;
  onCancel: () => void;
}) {
  return (
    <>
      <h1>Neues Passwort</h1>
      <p>Der Link gilt einmal. Danach meldest du dich mit dem neuen Passwort an.</p>
      {error ? <p className="staff-gate-error" role="alert">{error}</p> : null}
      <form
        className="staff-gate-form"
        onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          await onSubmit(String(data.get("password") ?? ""));
        }}
      >
        <label className="field-label">Neues Passwort<input name="password" type="password" minLength={12} maxLength={200} autoComplete="new-password" required /></label>
        <JellyButton className="full-width" variant="dark" type="submit" disabled={pending}>
          {pending ? "Wird gespeichert …" : "Passwort setzen"}
        </JellyButton>
      </form>
      <JellyButton variant="soft" type="button" onClick={onCancel}>Zur Anmeldung</JellyButton>
    </>
  );
}
