"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Cake, Info, Users, X } from "lucide-react";
import { toast } from "sonner";
import { DataTable, type DataColumn } from "@/components/data-table";
import { ListSearch } from "@/components/booking/booking-lists";
import { IntakePreviewDialog } from "@/components/booking/intake-preview-dialog";
import { IntakeRulesDialog } from "@/components/booking/intake-rules-dialog";
import { Block } from "@/components/ui/block";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { GlideSelect } from "@/components/ui/glide-select";
import { JellyButton } from "@/components/ui/jelly-button";
import { ActionButton, RowAction } from "@/components/ui/row-action";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { actionIcon } from "@/lib/ui/actions";
import { bookingFacts, dayLabel, detailFacts, euro, focusViewCardTitle, personFacts, ViewCard } from "./view-card";
import { MailSendPills } from "./mail-send-pills";
import { formatDayLabel, periodCovers, type BookingPeriod } from "@/lib/booking/period";
import {
  acceptOpenIntake,
  decideWebsiteRequest,
  deleteWebsiteRequest,
  fetchIntakePreview,
  fetchIntakeSettings,
  fetchWebsiteRequests,
  saveIntakeSettings,
  type IntakePreviewRow,
  type IntakeSettings,
  type WebsiteRequestRow,
  type WebsiteRequestStatus,
} from "@/lib/workspace/client";

const defaultIntake: IntakeSettings = {
  autoAccept: false,
  acceptBirthday: true,
  acceptKita: true,
  keepFull: true,
  acceptOpen: false,
};

function intakeNote(settings: IntakeSettings): string {
  if (!settings.autoAccept) return "Eingang von der Website. Annehmen prüft den Platz und legt daraus eine Buchung an.";
  if (settings.acceptOpen) {
    return settings.keepFull
      ? "Freie neue Anfragen werden angenommen. Offene Anfragen zeigt das Speichern zuerst in einer Übersicht. Ist das Zeitfenster voll, bleibt die Anfrage hier."
      : "Freie neue Anfragen werden angenommen. Offene Anfragen zeigt das Speichern zuerst in einer Übersicht. Volle Zeitfenster lehnt die Website ab.";
  }
  return settings.keepFull
    ? "Ist das Zeitfenster frei, wird die Anfrage sofort zur Buchung. Ist es voll, bleibt sie hier."
    : "Ist das Zeitfenster frei, wird die Anfrage sofort zur Buchung. Ist es voll, lehnt die Website sie ab.";
}

const statusLabel: Record<WebsiteRequestStatus, string> = {
  angefragt: "Angefragt",
  bearbeitet: "Bearbeitet",
  angenommen: "Angenommen",
  abgelehnt: "Abgelehnt",
};

function statusTone(status: WebsiteRequestStatus): string {
  if (status === "angefragt") return "amber";
  if (status === "bearbeitet") return "blue";
  if (status === "angenommen") return "green";
  return "orange";
}

function requestDate(row: WebsiteRequestRow): string {
  if (!row.payload) return "";
  return row.payload.buchung === "geburtstag" ? row.payload.datum : row.payload.wunschtermin;
}

function requestTime(row: WebsiteRequestRow): string {
  if (!row.payload) return "";
  return row.payload.zeitfenster.slice(0, 5);
}

function dateKey(iso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  return Number(iso.replaceAll("-", ""));
}

function timeKey(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

const requestColumns: DataColumn<WebsiteRequestRow>[] = [
  {
    id: "kind",
    label: "Art",
    kind: "text",
    raw: (row) => (row.kind === "geburtstag" ? "Geburtstag" : "Kita"),
    text: (row) => (row.kind === "geburtstag" ? "Geburtstag" : "Kita"),
    render: (row) => (
      <span className={"icon-tile small " + (row.kind === "geburtstag" ? "violet" : "green")} aria-hidden="true">
        {row.kind === "geburtstag" ? <Cake size={18} strokeWidth={1.8} /> : <Users size={18} strokeWidth={1.8} />}
      </span>
    ),
  },
  {
    id: "date",
    label: "Tag",
    kind: "number",
    raw: (row) => dateKey(requestDate(row)),
    text: (row) => {
      const date = requestDate(row);
      return date ? formatDayLabel(date) : "—";
    },
  },
  {
    id: "time",
    label: "Uhrzeit",
    kind: "number",
    raw: (row) => timeKey(requestTime(row)),
    text: (row) => requestTime(row) || "—",
  },
  {
    id: "name",
    label: "Name",
    kind: "text",
    raw: requestName,
    text: requestName,
    render: (row) => <strong>{requestName(row)}</strong>,
  },
  {
    id: "people",
    label: "Personen",
    kind: "number",
    raw: (row) => (row.payload ? row.payload.kinder : null),
    text: requestPeople,
  },
  {
    id: "price",
    label: "Preis",
    kind: "number",
    raw: (row) => row.payload?.summeVorschau ?? null,
    text: (row) => (row.payload ? euro(row.payload.summeVorschau) : "—"),
  },
  {
    id: "status",
    label: "Status",
    kind: "status",
    raw: (row) => row.status,
    text: (row) => statusLabel[row.status],
    render: (row) => <span className={"pill " + statusTone(row.status)}>{statusLabel[row.status]}</span>,
  },
  {
    id: "mail",
    label: "Mail",
    kind: "text",
    raw: (row) => (row.mails ?? []).map((mail) => mail.label).join(" "),
    text: (row) => (row.mails ?? []).map((mail) => mail.label).join(", ") || "—",
    render: (row) => <MailSendPills mails={row.mails} />,
  },
];

function requestName(row: WebsiteRequestRow): string {
  if (!row.payload) return "Unvollständige Anfrage";
  if (row.payload.buchung === "geburtstag") return `${row.payload.vorname} ${row.payload.nachname}`;
  return row.payload.einrichtung;
}

function requestWhen(row: WebsiteRequestRow): string {
  if (!row.payload) return "—";
  if (row.payload.buchung === "geburtstag") return `${dayLabel(row.payload.datum)} · ${row.payload.zeitfenster}`;
  return `${dayLabel(row.payload.wunschtermin)} · ${row.payload.zeitfenster}`;
}

function requestPeople(row: WebsiteRequestRow): string {
  if (!row.payload) return "—";
  if (row.payload.buchung === "geburtstag") {
    const toddlers =
      row.payload.kleinkinder > 0
        ? `, ${row.payload.kleinkinder} ${row.payload.kleinkinder === 1 ? "Kleinkind" : "Kleinkinder"}`
        : "";
    return `${row.payload.kinder} Kinder${toddlers}, ${row.payload.erwachsene} Erwachsene`;
  }
  return `${row.payload.kinder} Kinder, ${row.payload.paedagogen} Pädagogen, ${row.payload.begleitpersonen} Begleitpersonen`;
}

function RejectReveal({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  const Icon = actionIcon("reject");
  return (
    <TooltipProvider delayDuration={400}>
      <Tooltip>
        <TooltipTrigger asChild>
          <JellyButton type="button" variant="icon" tone="danger" disabled={disabled} aria-label="Ablehnen" onClick={onClick}>
            <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
          </JellyButton>
        </TooltipTrigger>
        <TooltipContent side="top" align="end" sideOffset={8}>Ablehnen</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

const requestScopes = [
  { value: "open", label: "Offen" },
  { value: "all", label: "Alle" },
] as const;

function isRequestScope(value: string): value is "open" | "all" {
  return value === "open" || value === "all";
}

export function BookingRequests({
  enabled,
  anchorDate,
  period,
  canAccept,
  canDecide,
  onChanged,
}: {
  enabled: boolean;
  anchorDate: string | null;
  period: BookingPeriod;
  canAccept: boolean;
  canDecide: boolean;
  onChanged: () => void;
}) {
  const [scope, setScope] = useState<"open" | "all">("open");
  const [query, setQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [rows, setRows] = useState<WebsiteRequestRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [intake, setIntake] = useState<IntakeSettings>(defaultIntake);
  const [settingsReady, setSettingsReady] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [previewRows, setPreviewRows] = useState<IntakePreviewRow[] | null>(null);
  const [previewStored, setPreviewStored] = useState(false);
  const pendingReason = useRef<Record<string, string>>({});

  const fromDate = period === "all" ? anchorDate ?? "" : "";

  const load = useCallback(async () => {
    if (!enabled) return;
    const next = await fetchWebsiteRequests(scope, fromDate || undefined);
    if (!next) {
      setFailed(true);
      setRows([]);
      return;
    }
    setFailed(false);
    setRows(next);
  }, [enabled, fromDate, scope]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void fetchIntakeSettings().then((value) => {
      if (cancelled || value === null) return;
      setIntake(value);
      setSettingsReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void (async () => {
      const next = await fetchWebsiteRequests(scope, fromDate || undefined);
      if (cancelled) return;
      if (!next) {
        setFailed(true);
        setRows([]);
        return;
      }
      setFailed(false);
      setRows(next);
    })();
    const timer = window.setInterval(() => {
      void load();
    }, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enabled, fromDate, scope, load]);

  const selected = rows?.find((row) => row.id === selectedId) ?? null;
  const decidable = selected?.status === "angefragt" || selected?.status === "bearbeitet";
  const acceptable = decidable || selected?.status === "abgelehnt";
  const visible = useMemo(() => {
    if (!rows) return null;
    if (!anchorDate) return rows;
    return rows.filter((row) => {
      const date = requestDate(row);
      if (period === "all" && !date) return true;
      return periodCovers(anchorDate, period, date);
    });
  }, [anchorDate, period, rows]);

  async function run(action: "bearbeitet" | "ablehnen" | "annehmen", target?: WebsiteRequestRow) {
    const row = target ?? selected;
    if (!row || busy) return;
    setBusy(true);
    setActionError("");
    const note = action === "ablehnen" ? (pendingReason.current[row.id] ?? row.rejectionReason) : "";
    const result = await decideWebsiteRequest(action, row.id, note);
    setBusy(false);
    if (!result.ok) {
      if (target && target.id !== selected?.id) toast(result.reason);
      else setActionError(result.reason);
      await load();
      return;
    }
    if (action === "annehmen" && result.reference && result.localDate && result.localTime) {
      toast(`Buchung ${result.reference} angenommen`, {
        description: `${requestName(row)}, ${dayLabel(result.localDate)} um ${result.localTime}${result.durationMinutes ? `, ${result.durationMinutes} Minuten` : ""}.`,
      });
      onChanged();
    } else if (action === "ablehnen") {
      toast("Anfrage abgelehnt", { description: `${requestName(row)}, ${requestWhen(row)}.` });
    } else {
      toast("Als bearbeitet markiert");
    }
    delete pendingReason.current[row.id];
    await load();
  }

  function closeRequest() {
    setSelectedId(null);
    setRejecting(false);
    setActionError("");
  }

  function openRequest(row: WebsiteRequestRow) {
    setSelectedId(row.id);
    setRejecting(false);
    setActionError("");
    setReason(row.rejectionReason);
  }

  async function removeRequest(row: WebsiteRequestRow) {
    if (busy || row.status !== "abgelehnt") return;
    setBusy(true);
    setActionError("");
    const result = await deleteWebsiteRequest(row.id);
    setBusy(false);
    if (!result.ok) {
      if (row.id === selectedId) setActionError(result.reason);
      else toast(result.reason);
      await load();
      return;
    }
    if (selectedId === row.id) closeRequest();
    toast("Anfrage gelöscht", { description: "Sie ist endgültig entfernt." });
    await load();
  }

  async function persistIntake(next: IntakeSettings, done: string) {
    if (busy) return;
    setBusy(true);
    const result = await saveIntakeSettings(next);
    if (!result.ok) {
      setBusy(false);
      toast(result.reason);
      return;
    }
    setIntake(result.settings);
    setRulesOpen(false);
    const includeStored = result.turnedOn;
    const reviewStored = result.settings.autoAccept && (result.settings.acceptOpen || includeStored);
    if (!reviewStored) {
      setBusy(false);
      toast(done);
      return;
    }
    const preview = await fetchIntakePreview(includeStored);
    setBusy(false);
    if (!preview) {
      toast("Die Zuordnung konnte nicht geladen werden.");
      return;
    }
    if (preview.length === 0) {
      toast(done);
      return;
    }
    setPreviewStored(includeStored);
    setPreviewRows(preview);
  }

  async function confirmPreview() {
    if (busy) return;
    setBusy(true);
    const result = await acceptOpenIntake(previewStored);
    setBusy(false);
    if (!result.ok) {
      toast(result.reason);
      return;
    }
    setPreviewRows(null);
    toast(
      result.acceptedOpen === 1
        ? "1 offene Anfrage wurde angenommen."
        : `${result.acceptedOpen} offene Anfragen wurden angenommen.`,
    );
    onChanged();
    await load();
  }

  async function refresh() {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }

  const listed = visible ?? [];
  const scopeFilter = (
    <>
      <GlideSelect
        options={[...requestScopes]}
        value={scope}
        onChange={(value) => {
          if (isRequestScope(value)) setScope(value);
        }}
        showTags={false}
        size="md"
        variant="button"
        ariaLabel="Anfragen"
      />
      <div className="intake-auto">
        <label className="intake-auto">
          <Switch
            checked={intake.autoAccept}
            disabled={!canAccept || !settingsReady || busy}
            onCheckedChange={(value) => {
              void persistIntake({ ...intake, autoAccept: value }, value ? "Freie Anfragen werden angenommen" : "Anfragen bleiben zur Prüfung");
            }}
            aria-label="Automatisch annehmen"
          />
          <span>Automatisch annehmen</span>
        </label>
        <ActionButton
          action="settings"
          variant="icon"
          disabled={!settingsReady}
          onClick={() => setRulesOpen(true)}
        />
      </div>
    </>
  );

  return (
    <Block
      title="Anfragen"
      count={enabled && visible && !failed ? listed.length : undefined}
      controls={enabled ? scopeFilter : undefined}
      actions={enabled ? (
        <>
          <ActionButton action="reload" variant="soft" disabled={refreshing} onClick={() => { void refresh(); }} />
          {rows ? <ListSearch query={query} onChange={setQuery} /> : null}
        </>
      ) : undefined}
      note={intakeNote(intake)}
    >
        {!enabled ? (
          <div className="empty-state">
            <Info size={22} />
            <p>Anfragen von der Website erscheinen hier, sobald der Arbeitsplatz angemeldet ist.</p>
          </div>
        ) : failed ? (
          <div className="callout amber" role="alert">
            <Info size={22} strokeWidth={1.8} />
            <div>
              <strong>Anfragen nicht geladen</strong>
              <p>Der Eingang ist gerade nicht erreichbar. Die Liste bleibt leer, bis er wieder antwortet.</p>
            </div>
          </div>
        ) : rows === null ? (
          <div className="empty-state" aria-live="polite">
            <h3>Anfragen werden geladen.</h3>
          </div>
        ) : (
          <DataTable
            rows={listed}
            columns={requestColumns}
            rowKey={(row) => row.id}
            query={query}
            onQueryChange={setQuery}
            rank={(row) => (row.status === "abgelehnt" ? 1 : 0)}
            initialSort={{ id: "date", direction: "asc" }}
            empty={
              rows.length > 0 ? (
                <div className="empty-state">
                  <h3>Keine Anfrage in diesem Zeitraum</h3>
                  <p>Ein anderer Zeitraum zeigt die übrigen Anfragen.</p>
                </div>
              ) : (
                <div className="empty-state">
                  <h3>{scope === "open" ? "Keine offenen Anfragen" : "Keine Anfragen"}</h3>
                  <p>{scope === "open" ? "Neue Anfragen von der Website erscheinen hier." : "Es ist noch nichts eingegangen."}</p>
                </div>
              )
            }
            actions={(row) => {
              const pending = row.status === "angefragt" || row.status === "bearbeitet";
              const canTake = pending || row.status === "abgelehnt";
              const name = requestName(row);
              return (
                <>
                  <RowAction action="open" rowName={name} onClick={() => openRequest(row)} />
                  {canTake && canAccept ? (
                    <RowAction
                      action="accept"
                      rowName={name}
                      disabled={busy}
                      onClick={() => { void run("annehmen", row); }}
                    />
                  ) : null}
                  {pending && canDecide ? (
                    <RowAction
                      action="reject"
                      rowName={name}
                      disabled={busy}
                      onClick={() => { void run("ablehnen", row); }}
                    />
                  ) : null}
                  {row.status === "abgelehnt" && canDecide ? (
                    <RowAction action="remove" rowName={name} disabled={busy} onClick={() => { void removeRequest(row); }} />
                  ) : null}
                </>
              );
            }}
          />
        )}
      <IntakeRulesDialog
        open={rulesOpen}
        settings={intake}
        canSave={canAccept}
        busy={busy}
        onOpenChange={setRulesOpen}
        onSave={(next) => persistIntake({ ...next, autoAccept: intake.autoAccept }, "Regeln gespeichert")}
      />
      <IntakePreviewDialog
        open={previewRows !== null}
        rows={previewRows ?? []}
        busy={busy}
        onOpenChange={(open) => {
          if (!open) setPreviewRows(null);
        }}
        onConfirm={() => {
          void confirmPreview();
        }}
      />
      <Dialog open={selected !== null} onOpenChange={(openDialog) => { if (!openDialog) closeRequest(); }}>
        <DialogContent showCloseButton={false} className="view-card sm:max-w-none" onOpenAutoFocus={focusViewCardTitle}>
          {selected ? (
            <ViewCard
              name={requestName(selected)}
              birthday={selected.kind === "geburtstag"}
              kind="Anfrage"
              status={statusLabel[selected.status]}
              tone={statusTone(selected.status)}
              description={requestWhen(selected)}
              facts={bookingFacts(selected)}
              people={personFacts(selected)}
              details={detailFacts(selected)}
              mails={selected.mails && selected.mails.length > 0 ? <MailSendPills mails={selected.mails} empty="none" /> : undefined}
              notice={
                <>
                  {rejecting && decidable ? (
                    <label className="field-label view-card-reason">
                      Grund beim Ablehnen
                      <input autoFocus value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
                    </label>
                  ) : null}
                  {actionError ? <div className="callout amber"><Info size={20} strokeWidth={1.8} /><p>{actionError}</p></div> : null}
                </>
              }
              actions={
                <>
                  {decidable && canDecide ? (
                    rejecting ? (
                      <RowAction
                        action="reject"
                        rowName={requestName(selected)}
                        disabled={busy}
                        onClick={() => {
                          pendingReason.current[selected.id] = reason.trim();
                          void run("ablehnen", selected);
                        }}
                      />
                    ) : (
                      <RejectReveal disabled={busy} onClick={() => setRejecting(true)} />
                    )
                  ) : null}
                  {acceptable && canAccept ? (
                    <RowAction action="accept" rowName={requestName(selected)} disabled={busy} onClick={() => { void run("annehmen", selected); }} />
                  ) : null}
                  {selected.status === "abgelehnt" && canDecide ? (
                    <RowAction action="remove" rowName={requestName(selected)} disabled={busy} onClick={() => { void removeRequest(selected); }} />
                  ) : null}
                  <DialogClose className="icon-button" aria-label="Schließen"><X size={16} strokeWidth={1.8} aria-hidden="true" /></DialogClose>
                </>
              }
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </Block>
  );
}
