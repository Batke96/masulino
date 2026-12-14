"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Baby, Banknote, Cake, CalendarDays, ChevronDown, Clock3, Info, Mail, MapPin, Package, Phone, School, User, Users, X, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { DataTable, type DataColumn } from "@/components/data-table";
import { ListSearch } from "@/components/booking/booking-lists";
import { Block } from "@/components/ui/block";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { GlideSelect } from "@/components/ui/glide-select";
import { JellyButton } from "@/components/ui/jelly-button";
import { ActionButton, RowAction } from "@/components/ui/row-action";
import { actionIcon } from "@/lib/ui/actions";
import "./booking-requests.css";
import { formatDayLabel, periodCovers, type BookingPeriod } from "@/lib/booking/period";
import {
  decideWebsiteRequest,
  deleteWebsiteRequest,
  fetchWebsiteRequests,
  type WebsiteRequestRow,
  type WebsiteRequestStatus,
} from "@/lib/workspace/client";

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

function euro(cents: number): string {
  const whole = Math.trunc(cents / 100).toLocaleString("de-DE");
  const fraction = String(Math.abs(cents % 100)).padStart(2, "0");
  return `${whole},${fraction} €`;
}

function dayLabel(iso: string): string {
  const [year, month, day] = iso.split("-");
  if (!year || !month || !day) return iso;
  return `${day}.${month}.${year}`;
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
];

function receivedLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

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
    return `${row.payload.kinder} Kinder, ${row.payload.erwachsene} Erwachsene`;
  }
  return `${row.payload.kinder} Kinder, ${row.payload.paedagogen} Pädagogen, ${row.payload.begleitpersonen} Begleitpersonen`;
}

function textOrDash(value: string): string {
  return value.trim() ? value : "—";
}

type Fact = { label: string; value: string; icon: LucideIcon; wide?: boolean };

const factIcon = { size: 18, strokeWidth: 1.8, "aria-hidden": true as const };

function counted(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function bookingFacts(row: WebsiteRequestRow): Fact[] {
  const payload = row.payload;
  if (!payload) return [{ label: "Inhalt", value: "Die gespeicherten Felder lassen sich nicht anzeigen.", icon: Info }];
  if (payload.buchung === "geburtstag") {
    return [
      { label: "Art", value: "Geburtstag", icon: Cake },
      { label: "Paket", value: payload.paket === "deluxe" ? "Deluxe" : "Comfort", icon: Package },
      { label: "Datum", value: dayLabel(payload.datum), icon: CalendarDays },
      { label: "Zeitfenster", value: payload.zeitfenster, icon: Clock3 },
      { label: "Kinder", value: counted(payload.kinder, "Kind", "Kinder"), icon: Baby },
      { label: "Kleinkinder", value: counted(payload.kleinkinder, "Kleinkind", "Kleinkinder"), icon: Baby },
      { label: "Erwachsene", value: counted(payload.erwachsene, "Erwachsener", "Erwachsene"), icon: User },
      { label: "Preis", value: euro(payload.summeVorschau), icon: Banknote },
    ];
  }
  return [
    { label: "Art", value: "Kita", icon: School },
    { label: "Datum", value: dayLabel(payload.wunschtermin), icon: CalendarDays },
    { label: "Zeitfenster", value: payload.zeitfenster, icon: Clock3 },
    { label: "Kinder", value: counted(payload.kinder, "Kind", "Kinder"), icon: Baby },
    { label: "Pädagogen", value: counted(payload.paedagogen, "Pädagoge", "Pädagogen"), icon: Users },
    { label: "Begleitpersonen", value: counted(payload.begleitpersonen, "Begleitperson", "Begleitpersonen"), icon: User },
    { label: "Preis", value: euro(payload.summeVorschau), icon: Banknote },
  ];
}

function personFacts(row: WebsiteRequestRow): Fact[] {
  const payload = row.payload;
  if (!payload) return [];
  const contact = [
    { label: "Anrede", value: payload.anrede, icon: User },
    { label: "Adresse", value: payload.adresse, icon: MapPin, wide: true },
    { label: "PLZ", value: payload.plz, icon: MapPin },
    { label: "E-Mail", value: payload.email, icon: Mail, wide: true },
    { label: "Telefon", value: payload.telefon, icon: Phone },
  ];
  if (payload.buchung === "geburtstag") {
    return [
      { label: "Geburtstagskind", value: payload.kind_name, icon: Cake },
      { label: "Alter", value: payload.kind_alter, icon: Cake },
      { label: "Vorname", value: payload.vorname, icon: User },
      { label: "Nachname", value: payload.nachname, icon: User },
      ...contact,
    ];
  }
  return [
    { label: "Einrichtung", value: payload.einrichtung, icon: School },
    { label: "Einrichtungsart", value: payload.art, icon: School },
    { label: "Ansprechpartner", value: payload.ansprechpartner, icon: User },
    ...contact,
  ];
}

function detailFacts(row: WebsiteRequestRow): Fact[] {
  const payload = row.payload;
  const facts: Fact[] = [{ label: "Eingang", value: receivedLabel(row.receivedAt), icon: Clock3 }];
  if (row.reference) facts.push({ label: "Buchung", value: row.reference, icon: Package });
  if (row.rejectionReason.trim()) facts.push({ label: "Grund", value: row.rejectionReason, icon: Info, wide: true });
  if (!payload) return facts;
  if (payload.buchung === "geburtstag") {
    facts.push({ label: "Erwachsenenzusatz", value: payload.erwachsenenZusatz ? "Ja" : "Nein", icon: User });
  }
  facts.push(
    { label: "Nachricht", value: textOrDash(payload.nachricht), icon: Info, wide: true },
    { label: "Quelle", value: textOrDash(payload.quelle), icon: Info },
  );
  return facts;
}

function FactGrid({ facts }: { facts: Fact[] }) {
  return (
    <div className="request-facts">
      {facts.map((fact) => {
        const Icon = fact.icon;
        return (
          <p key={fact.label} className={fact.wide ? "is-wide" : undefined}>
            <Icon {...factIcon} />
            <span>
              <span className="request-fact-label">{fact.label}</span>
              <strong>{fact.value}</strong>
            </span>
          </p>
        );
      })}
    </div>
  );
}

function FactFold({ title, facts }: { title: string; facts: Fact[] }) {
  if (facts.length === 0) return null;
  return (
    <details className="request-fold">
      <summary>
        <ChevronDown className="request-fold-chevron" size={16} strokeWidth={1.8} aria-hidden="true" />
        {title}
      </summary>
      <FactGrid facts={facts} />
    </details>
  );
}

const AcceptIcon = actionIcon("accept");
const RejectIcon = actionIcon("reject");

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
  const [armed, setArmed] = useState<{ id: string; action: "annehmen" | "ablehnen"; token: number } | null>(null);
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
        description: `${dayLabel(result.localDate)} um ${result.localTime}${result.durationMinutes ? `, ${result.durationMinutes} Minuten` : ""}. Keine Nachricht an die Website.`,
      });
      onChanged();
    } else if (action === "ablehnen") {
      toast("Anfrage abgelehnt", { description: "Es wurde keine Nachricht verschickt." });
    } else {
      toast("Als bearbeitet markiert");
    }
    delete pendingReason.current[row.id];
    setArmed((current) => (current?.id === row.id && current.action === action ? null : current));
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

  function armRequest(row: WebsiteRequestRow, action: "annehmen" | "ablehnen") {
    if (action === "ablehnen") pendingReason.current[row.id] = reason.trim();
    setArmed({ id: row.id, action, token: Date.now() });
    closeRequest();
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
      note="Eingang von der Website. Annehmen prüft den Platz und legt daraus eine Buchung an."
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
                      armToken={armed?.id === row.id && armed.action === "annehmen" ? armed.token : undefined}
                      onClick={() => { void run("annehmen", row); }}
                    />
                  ) : null}
                  {pending && canDecide ? (
                    <RowAction
                      action="reject"
                      rowName={name}
                      disabled={busy}
                      armToken={armed?.id === row.id && armed.action === "ablehnen" ? armed.token : undefined}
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
      <Dialog open={selected !== null} onOpenChange={(openDialog) => { if (!openDialog) closeRequest(); }}>
        <DialogContent showCloseButton={false} className="request-dialog sm:max-w-none">
          {selected ? (
            <>
              <div className="request-dialog-head">
                <div className="request-dialog-title">
                  <DialogTitle>Anfrage: {requestName(selected)}</DialogTitle>
                  <span className={"pill " + statusTone(selected.status)}>{statusLabel[selected.status]}</span>
                </div>
                <div className="request-dialog-actions">
                  {decidable && canDecide ? (
                    <JellyButton type="button" variant="soft" tone="danger" disabled={busy} onClick={() => {
                      if (!rejecting) {
                        setRejecting(true);
                        return;
                      }
                      armRequest(selected, "ablehnen");
                    }}>
                      <RejectIcon size={18} strokeWidth={1.8} aria-hidden="true" />
                      <span>Ablehnen</span>
                    </JellyButton>
                  ) : null}
                  {acceptable && canAccept ? (
                    <JellyButton type="button" variant="soft" tone="present" disabled={busy} onClick={() => armRequest(selected, "annehmen")}>
                      <AcceptIcon size={18} strokeWidth={1.8} aria-hidden="true" />
                      <span>Annehmen</span>
                    </JellyButton>
                  ) : null}
                  {selected.status === "abgelehnt" && canDecide ? (
                    <ActionButton action="remove" variant="icon" disabled={busy} onClick={() => { void removeRequest(selected); }} />
                  ) : null}
                  <DialogClose className="icon-button request-dialog-close" aria-label="Schließen"><X size={18} strokeWidth={1.8} /></DialogClose>
                </div>
              </div>
              <DialogDescription className="sr-only">{requestWhen(selected)}</DialogDescription>
              {rejecting && decidable ? (
                <label className="field-label request-reason">
                  Grund beim Ablehnen
                  <input autoFocus value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
                </label>
              ) : null}
              {actionError ? <div className="callout amber"><Info size={20} strokeWidth={1.8} /><p>{actionError}</p></div> : null}
              <section className="request-section" aria-label="Buchungsinformationen">
                <h3>Buchungsinformationen</h3>
                <FactGrid facts={bookingFacts(selected)} />
              </section>
              {acceptable ? <p className="request-fine">Annehmen legt die Buchung an. Es geht keine Nachricht raus.</p> : null}
              <FactFold title="Personendaten" facts={personFacts(selected)} />
              <FactFold title="Buchungsdetails" facts={detailFacts(selected)} />
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </Block>
  );
}
