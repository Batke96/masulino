"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import {
  describeItFailure,
  fetchItDirectory,
  fetchItReport,
  inviteItStaff,
  restoreItMembership,
  suspendItMembership,
  type ApiFailure,
  type ItDirectory,
  type ItInvitation,
  type ItMember,
  type ItReport,
} from "@/lib/workspace/it-client";
import { ListSearch } from "@/components/booking/booking-lists";
import { DataTable, type DataColumn } from "@/components/data-table";
import { ItMails } from "@/components/it/it-mails";
import { ItRecordsView } from "@/components/it/it-records";
import { ItUsers } from "@/components/it/it-users";
import { Block } from "@/components/ui/block";
import "./it-people.css";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { GlideSelect } from "@/components/ui/glide-select";
import { ActionButton, RowAction } from "@/components/ui/row-action";

const roleLabel: Record<string, string> = {
  tenant_owner: "Inhaber",
  it: "IT",
  lead: "Leiter",
  employee: "Mitarbeiter",
  tenant_administrator: "IT",
  location_manager: "Leiter",
  shift_lead: "Leiter",
  reception: "Mitarbeiter",
};

const tenantWideRoles = new Set(["tenant_owner", "it"]);

function grantText(member: ItMember): string {
  return member.grants.map((grant) => `${roleLabel[grant.roleKey] ?? grant.roleKey}${grant.locationName ? ` · ${grant.locationName}` : ""}`).join(", ") || "Keine Rolle";
}

const invitationColumns: DataColumn<ItInvitation>[] = [
  { id: "email", label: "E-Mail", kind: "text", raw: (row) => row.email, text: (row) => row.email },
  { id: "role", label: "Rolle", kind: "text", raw: (row) => roleLabel[row.roleKey] ?? row.roleKey, text: (row) => roleLabel[row.roleKey] ?? row.roleKey },
  { id: "location", label: "Standort", kind: "text", raw: (row) => row.locationName ?? "Gesamter Betrieb", text: (row) => row.locationName ?? "Gesamter Betrieb" },
  { id: "expires", label: "Gültig bis", kind: "text", raw: (row) => row.expiresAt, text: (row) => new Date(row.expiresAt).toLocaleString("de-DE") },
];

const memberColumns: DataColumn<ItMember>[] = [
  { id: "name", label: "Name", kind: "text", raw: (row) => row.displayName, text: (row) => row.displayName, render: (row) => <strong>{row.displayName}</strong> },
  { id: "email", label: "E-Mail", kind: "text", raw: (row) => row.email, text: (row) => row.email },
  { id: "roles", label: "Rollen", kind: "text", raw: grantText, text: grantText },
  { id: "status", label: "Status", kind: "text", raw: (row) => statusLabel[row.status] ?? row.status, text: (row) => statusLabel[row.status] ?? row.status },
];

const statusLabel: Record<string, string> = {
  active: "Aktiv",
  suspended: "Gesperrt",
  revoked: "Entzogen",
  confirmed: "Bestätigt",
  requested: "Angefragt",
  cancelled: "Storniert",
  completed: "Abgeschlossen",
  draft: "Entwurf",
  no_show: "Nicht erschienen",
  published: "Veröffentlicht",
  unpublished: "Nicht veröffentlicht",
  inactive: "Inaktiv",
};

function fail(result: ApiFailure): void {
  toast(describeItFailure(result.error, result.details));
}

function euro(minor: number, currency: string): string {
  return (minor / 100).toLocaleString("de-DE", { style: "currency", currency: currency || "EUR" });
}

const areas = [
  { value: "users", label: "Benutzer" },
  { value: "reports", label: "Auswertungen" },
  { value: "records", label: "Stammdaten" },
  { value: "mails", label: "Mails" },
] as const;

type ItArea = (typeof areas)[number]["value"];

function isItArea(value: string): value is ItArea {
  return areas.some((item) => item.value === value);
}

function dateLabel(value: string): string {
  const [year, month, day] = value.split("-");
  if (!year || !month || !day) return value;
  return `${day}.${month}.${year}`;
}

function keepRows() {}

type DayCount = ItReport["countsByDay"][number];
type UpcomingRow = ItReport["upcoming"][number];

const dayColumns: DataColumn<DayCount>[] = [
  { id: "day", label: "Tag", kind: "text", raw: (row) => row.localDate, text: (row) => dateLabel(row.localDate) },
  { id: "count", label: "Anzahl", kind: "number", raw: (row) => row.count, text: (row) => String(row.count) },
];

const upcomingColumns: DataColumn<UpcomingRow>[] = [
  { id: "date", label: "Datum", kind: "text", raw: (row) => row.localDate, text: (row) => dateLabel(row.localDate) },
  { id: "time", label: "Zeit", kind: "text", raw: (row) => row.localTime, text: (row) => row.localTime },
  { id: "name", label: "Name", kind: "text", raw: (row) => row.organizerName, text: (row) => row.organizerName, render: (row) => <strong>{row.organizerName}</strong> },
  { id: "package", label: "Paket", kind: "text", raw: (row) => row.packageName, text: (row) => row.packageName },
  { id: "status", label: "Status", kind: "text", raw: (row) => statusLabel[row.status] ?? row.status, text: (row) => statusLabel[row.status] ?? row.status },
  { id: "reference", label: "Referenz", kind: "text", raw: (row) => row.reference, text: (row) => row.reference },
];

export function ItWorkspace() {
  const [tab, setTab] = useState<ItArea>("users");
  const [areaSlot, setAreaSlot] = useState<HTMLElement | null>(null);
  const [directory, setDirectory] = useState<ItDirectory | null>(null);
  const [report, setReport] = useState<ItReport | null>(null);
  const [locationId, setLocationId] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [email, setEmail] = useState("");
  const [roleKey, setRoleKey] = useState("employee");
  const [inviteLocation, setInviteLocation] = useState("");
  const [acceptPath, setAcceptPath] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteQuery, setInviteQuery] = useState("");
  const [memberQuery, setMemberQuery] = useState("");
  const [upcomingQuery, setUpcomingQuery] = useState("");
  const [rangeError, setRangeError] = useState("");
  const [reportFailed, setReportFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const appliedRange = useRef({ from: "", to: "" });

  async function loadDirectory() {
    const result = await fetchItDirectory();
    if (!result.ok) {
      fail(result);
      setReportFailed(true);
      return;
    }
    setDirectory(result.data);
    setRoleKey((current) => (result.data.roles.includes(current) ? current : result.data.roles[0] ?? ""));
    setInviteLocation((current) => current || result.data.locations[0]?.id || "");
    setLocationId((current) => current || result.data.locations[0]?.id || "");
  }

  async function loadReport(nextLocation = locationId, from = fromDate, to = toDate) {
    if (!nextLocation) return;
    if (from && to && to < from) {
      setRangeError("Bis liegt vor Von. Die letzte Auswertung bleibt stehen.");
      return;
    }
    setRangeError("");
    const result = await fetchItReport(nextLocation, from, to);
    if (!result.ok) {
      fail(result);
      setReportFailed(true);
      return;
    }
    setReportFailed(false);
    setUpcomingQuery("");
    appliedRange.current = { from: result.data.fromDate, to: result.data.toDate };
    setReport(result.data);
    setFromDate(result.data.fromDate);
    setToDate(result.data.toDate);
  }

  function changeRange(nextFrom: string, nextTo: string) {
    setFromDate(nextFrom);
    setToDate(nextTo);
    if (!locationId || !nextFrom || !nextTo) return;
    void loadReport(locationId, nextFrom, nextTo);
  }

  useLayoutEffect(() => {
    setAreaSlot(document.getElementById("it-area-slot"));
  }, []);

  useEffect(() => {
    void loadDirectory();
  }, []);

  useEffect(() => {
    if (!locationId) return;
    void loadReport(locationId, appliedRange.current.from, appliedRange.current.to);
  }, [locationId]);

  async function invite(event?: FormEvent) {
    event?.preventDefault();
    if (!email.trim() || !roleKey || busy) return;
    setBusy(true);
    const result = await inviteItStaff({
      email: email.trim(),
      roleKey,
      locationId: tenantWideRoles.has(roleKey) ? null : inviteLocation,
    });
    setBusy(false);
    if (!result.ok) {
      fail(result);
      return;
    }
    setAcceptPath(result.data.acceptPath);
    setEmail("");
    toast("Einladung gespeichert. Es wurde keine E-Mail gesendet.");
    await loadDirectory();
  }

  async function changeMembership(id: string, mode: "suspend" | "restore") {
    setBusy(true);
    const result = mode === "suspend" ? await suspendItMembership(id) : await restoreItMembership(id);
    setBusy(false);
    if (!result.ok) {
      fail(result);
      return;
    }
    toast(mode === "suspend" ? "Mitgliedschaft gesperrt." : "Mitgliedschaft wieder aktiv.");
    await loadDirectory();
  }

  function closeInvite() {
    setInviteOpen(false);
    setAcceptPath("");
  }

  return (
    <div className="it-workspace">
      {areaSlot ? createPortal(
        <GlideSelect
          options={[...areas]}
          value={tab}
          onChange={(next) => {
            if (isItArea(next)) setTab(next);
          }}
          showTags={false}
          variant="button"
          size="md"
          ariaLabel="Bereich"
          align="right"
        />,
        areaSlot,
      ) : null}

      {tab === "mails" ? <ItMails /> : null}

      {tab === "users" ? (
        <div className="it-people">
          <ItUsers />
          <Block
            title="Offene Einladungen"
            count={directory ? directory.invitations.length : undefined}
            actions={(
              <>
                <ActionButton action="invite" variant="dark" disabled={!directory} onClick={() => setInviteOpen(true)} />
                {directory && directory.invitations.length > 0 ? <ListSearch query={inviteQuery} onChange={setInviteQuery} /> : null}
              </>
            )}
            note="Eine Einladung setzt kein Passwort. Der Annahmelink erscheint nur einmal, und es wird keine E-Mail gesendet."
          >
            {!directory ? <div className="empty-state"><h3>Einladungen werden geladen.</h3></div> : (
              <DataTable
                rows={directory.invitations}
                columns={invitationColumns}
                rowKey={(row) => row.id}
                query={inviteQuery}
                onQueryChange={setInviteQuery}
                initialSort={{ id: "email", direction: "asc" }}
                empty={<div className="empty-state"><h3>Keine offene Einladung.</h3></div>}
              />
            )}
          </Block>
          <Block
            title="Mitgliedschaften"
            count={directory ? directory.members.length : undefined}
            actions={directory && directory.members.length > 0 ? <ListSearch query={memberQuery} onChange={setMemberQuery} /> : undefined}
            note="Sperren setzt die Mitgliedschaft aus. Wiederherstellen macht sie erneut aktiv."
          >
            {!directory ? <div className="empty-state"><h3>Mitgliedschaften werden geladen.</h3></div> : (
              <DataTable
                rows={directory.members}
                columns={memberColumns}
                rowKey={(row) => row.id}
                query={memberQuery}
                onQueryChange={setMemberQuery}
                initialSort={{ id: "name", direction: "asc" }}
                empty={<div className="empty-state"><h3>Keine Mitgliedschaft.</h3></div>}
                actions={(member) => member.status === "active" ? (
                  <RowAction action="suspend" rowName={member.displayName} disabled={busy} onClick={() => void changeMembership(member.id, "suspend")} />
                ) : member.status === "suspended" ? (
                  <RowAction action="restore" rowName={member.displayName} disabled={busy} onClick={() => void changeMembership(member.id, "restore")} />
                ) : null}
              />
            )}
          </Block>
        </div>
      ) : null}

      {tab === "reports" ? (
        <div className="it-reports">
          {directory && locationId ? (
            <div className="it-report-filters">
              <GlideSelect
                options={directory.locations.map((location) => ({ value: location.id, label: location.name }))}
                value={locationId}
                onChange={setLocationId}
                showTags={false}
                variant="button"
                size="md"
                ariaLabel="Standort"
              />
              <label className="it-report-date" data-invalid={rangeError ? "true" : undefined}>
                Von
                <input
                  type="date"
                  aria-label="Von"
                  aria-invalid={rangeError ? true : undefined}
                  aria-describedby={rangeError ? "it-report-range" : undefined}
                  value={fromDate}
                  onChange={(event) => changeRange(event.target.value, toDate)}
                />
              </label>
              <label className="it-report-date" data-invalid={rangeError ? "true" : undefined}>
                Bis
                <input
                  type="date"
                  aria-label="Bis"
                  aria-invalid={rangeError ? true : undefined}
                  aria-describedby={rangeError ? "it-report-range" : undefined}
                  value={toDate}
                  onChange={(event) => changeRange(fromDate, event.target.value)}
                />
              </label>
              {rangeError ? <p className="it-report-range" id="it-report-range" role="alert">{rangeError}</p> : null}
            </div>
          ) : null}
          {report ? (
            <>
              <Block title="Gebuchter Wert">
                {report.bookedValue ? (
                  <>
                    <p className="it-report-figure">{euro(report.bookedValue.bookedValueMinor, report.bookedValue.currency)}</p>
                    <p className="it-report-caption">Kinderzahl mal Paketpreis plus Erwachsenenpauschale. Nur bestätigte und abgeschlossene Besuche. Keine eingegangene Zahlung.</p>
                    {report.bookedValue.collectedPayments.connected ? (
                      <p className="it-report-caption">Erfasste Zahlungen: {euro(report.bookedValue.collectedPayments.amountMinor ?? 0, report.bookedValue.collectedPayments.currency ?? report.bookedValue.currency)}</p>
                    ) : null}
                  </>
                ) : (
                  <div className="empty-state"><h3>Für diese Rolle nicht freigegeben.</h3></div>
                )}
              </Block>
              <Block
                title="Anzahl je Tag"
                note={report.activityDenied ? undefined : "Bestätigte, angefragte und abgeschlossene Besuche."}
              >
                {report.activityDenied ? (
                  <div className="empty-state"><h3>Die Reservierungsliste ist für diese Rolle nicht freigegeben.</h3></div>
                ) : (
                  <DataTable
                    rows={report.countsByDay}
                    columns={dayColumns}
                    rowKey={(row) => row.localDate}
                    query=""
                    onQueryChange={keepRows}
                    initialSort={{ id: "day", direction: "asc" }}
                    empty={<div className="empty-state"><h3>Keine Reservierung in diesem Zeitraum.</h3></div>}
                  />
                )}
              </Block>
              <Block
                title="Bevorstehende Reservierungen"
                count={report.activityDenied ? undefined : report.upcoming.length}
                note={report.activityDenied ? undefined : "Ab heute im gewählten Zeitraum. Bestätigt oder angefragt."}
                actions={!report.activityDenied && report.upcoming.length > 0 ? <ListSearch query={upcomingQuery} onChange={setUpcomingQuery} /> : undefined}
              >
                {report.activityDenied ? (
                  <div className="empty-state"><h3>Die Reservierungsliste ist für diese Rolle nicht freigegeben.</h3></div>
                ) : (
                  <DataTable
                    rows={report.upcoming}
                    columns={upcomingColumns}
                    rowKey={(row) => row.id}
                    query={upcomingQuery}
                    onQueryChange={setUpcomingQuery}
                    initialSort={{ id: "date", direction: "asc" }}
                    empty={<div className="empty-state"><h3>Keine bevorstehende Reservierung.</h3></div>}
                  />
                )}
              </Block>
            </>
          ) : reportFailed ? (
            <div className="empty-state"><h3>Die Auswertung ist nicht erreichbar.</h3></div>
          ) : (
            <div className="empty-state" aria-live="polite"><h3>Die Auswertung wird geladen.</h3></div>
          )}
        </div>
      ) : null}

      {tab === "records" ? (
        <ItRecordsView
          locationId={locationId}
          onLocationChange={setLocationId}
        />
      ) : null}
      <Dialog open={inviteOpen} onOpenChange={(open) => { if (!open) closeInvite(); }}>
        <DialogContent className="it-form-dialog" showCloseButton={false}>
          <DialogTitle>Einladen</DialogTitle>
          <DialogDescription>
            Eine Einladung setzt kein Passwort. Der Annahmelink erscheint nur einmal, und es wird keine E-Mail gesendet.
          </DialogDescription>
          {acceptPath ? (
            <>
              <div className="callout blue" role="status">
                <div>
                  <strong>Annahmelink</strong>
                  <p className="it-link">{acceptPath}</p>
                  <p>Nur diese Anzeige enthält den Link. Nach dem Schließen ist er nicht mehr sichtbar.</p>
                </div>
              </div>
              <div className="it-dialog-actions">
                <ActionButton action="close" variant="soft" onClick={closeInvite} />
              </div>
            </>
          ) : (
            <form className="it-dialog-form" onSubmit={invite}>
              <label className="field-label">E-Mail
                <input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="off" />
              </label>
              <label className="field-label">Rolle
                <GlideSelect
                  options={(directory?.roles ?? []).map((role) => ({ value: role, label: roleLabel[role] ?? role }))}
                  value={roleKey}
                  onChange={setRoleKey}
                  showTags={false}
                  size="md"
                  ariaLabel="Rolle"
                />
              </label>
              {tenantWideRoles.has(roleKey) ? null : (
                <label className="field-label">Standort
                  <GlideSelect
                    options={(directory?.locations ?? []).map((location) => ({ value: location.id, label: location.name }))}
                    value={inviteLocation}
                    onChange={setInviteLocation}
                    showTags={false}
                    size="md"
                    ariaLabel="Standort"
                  />
                </label>
              )}
              <div className="it-dialog-actions">
                <ActionButton action="cancel" variant="soft" onClick={closeInvite} />
                <ActionButton action="invite" variant="dark" disabled={busy || !roleKey} busy={busy} onClick={() => void invite()} />
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
