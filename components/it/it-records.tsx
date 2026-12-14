"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import {
  addItClosure,
  cancelItReservation,
  describeItFailure,
  fetchItRecords,
  rescheduleItReservation,
  saveItCombination,
  saveItPackage,
  saveItResource,
  saveItVenue,
  saveReservationContact,
  type ApiFailure,
  type ItClosure,
  type ItCombination,
  type ItPackage,
  type ItRecords,
  type ItReservation,
  type ItResource,
} from "@/lib/workspace/it-client";
import { ListSearch } from "@/components/booking/booking-lists";
import { DataTable, type DataColumn } from "@/components/data-table";
import { Block } from "@/components/ui/block";
import { GlideSelect } from "@/components/ui/glide-select";
import { ActionButton } from "@/components/ui/row-action";
import type { ActionId } from "@/lib/ui/actions";
import "./it-people.css";

const recordStatus: Record<string, string> = {
  active: "Aktiv",
  inactive: "Inaktiv",
  confirmed: "Bestätigt",
  requested: "Angefragt",
  cancelled: "Storniert",
  completed: "Abgeschlossen",
  draft: "Entwurf",
  no_show: "Nicht erschienen",
  published: "Veröffentlicht",
  unpublished: "Nicht veröffentlicht",
};

function fail(result: ApiFailure): void {
  toast(describeItFailure(result.error, result.details));
}

function euro(minor: number, currency: string): string {
  return (minor / 100).toLocaleString("de-DE", { style: "currency", currency: currency || "EUR" });
}

function dateLabel(value: string): string {
  const [year, month, day] = value.split("-");
  if (!year || !month || !day) return value;
  return `${day}.${month}.${year}`;
}

function digits(value: string): number {
  return Number(value.replace(/\D/g, "") || "0");
}

function keepRows() {}

function RecordRead({ children }: { children: ReactNode }) {
  return <span className="it-record-read">{children}</span>;
}

function reservationLabel(item: ItReservation): string {
  return `${dateLabel(item.localDate)} ${item.localTime} · ${item.organizerName} · ${item.reference}`;
}

function FormSubmit({
  action,
  label,
  variant,
  disabled,
}: {
  action: ActionId;
  label?: string;
  variant?: "dark" | "soft";
  disabled?: boolean;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <ActionButton
      ref={ref}
      action={action}
      label={label}
      variant={variant}
      disabled={disabled}
      onClick={() => {
        const form = ref.current?.closest("form");
        if (form instanceof HTMLFormElement) form.requestSubmit();
      }}
    />
  );
}

const closureColumns: DataColumn<ItClosure>[] = [
  { id: "from", label: "Von", kind: "text", raw: (row) => row.startsOn, text: (row) => dateLabel(row.startsOn) },
  { id: "to", label: "Bis", kind: "text", raw: (row) => row.endsOn, text: (row) => dateLabel(row.endsOn) },
  { id: "reason", label: "Grund", kind: "text", raw: (row) => row.reason, text: (row) => row.reason },
];

export function ItRecordsView({
  locationId,
  locations,
  onLocationChange,
}: {
  locationId: string;
  locations: Array<{ id: string; name: string }>;
  onLocationChange: (locationId: string) => void;
}) {
  const [records, setRecords] = useState<ItRecords | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [packages, setPackages] = useState<ItPackage[]>([]);
  const [packageEditId, setPackageEditId] = useState<string | null>(null);
  const [resources, setResources] = useState<ItResource[]>([]);
  const [resourceEditId, setResourceEditId] = useState<string | null>(null);
  const [resourceQuery, setResourceQuery] = useState("");
  const [combinations, setCombinations] = useState<ItCombination[]>([]);
  const [closure, setClosure] = useState({ startsOn: "", endsOn: "", reason: "" });
  const [closureQuery, setClosureQuery] = useState("");
  const [slug, setSlug] = useState("");
  const [reservationId, setReservationId] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [moveDate, setMoveDate] = useState("");
  const [moveTime, setMoveTime] = useState("14:00");
  const keptReservation = useRef("");

  function applyRecords(data: ItRecords) {
    setRecords(data);
    setFailed(false);
    setPackages(data.packages);
    setPackageEditId(null);
    setResources(data.resources);
    setResourceEditId(null);
    if (records?.locationId !== data.locationId) setResourceQuery("");
    setCombinations(data.combinations);
    setSlug(data.venue?.publicSlug ?? "");
    setClosure((current) => ({
      startsOn: current.startsOn || data.reservations[0]?.localDate || "",
      endsOn: current.endsOn || data.reservations[0]?.localDate || "",
      reason: current.reason,
    }));
    const selected = data.reservations.find((item) => item.id === keptReservation.current) ?? data.reservations[0];
    if (selected) {
      keptReservation.current = selected.id;
      setReservationId(selected.id);
      setPhone(selected.organizerPhone);
      setNotes(selected.notes);
      setMoveDate(selected.localDate);
      setMoveTime(selected.localTime);
    } else {
      keptReservation.current = "";
      setReservationId("");
    }
    if (data.locationId !== locationId) onLocationChange(data.locationId);
  }

  async function reload(nextLocation = locationId) {
    const result = await fetchItRecords(nextLocation || undefined);
    if (!result.ok) {
      fail(result);
      setFailed(true);
      setRecords(null);
      return;
    }
    applyRecords(result.data);
  }

  useEffect(() => {
    if (!locationId) return;
    let cancelled = false;
    void (async () => {
      const result = await fetchItRecords(locationId);
      if (cancelled) return;
      if (!result.ok) {
        fail(result);
        setFailed(true);
        setRecords(null);
        return;
      }
      applyRecords(result.data);
    })();
    return () => {
      cancelled = true;
    };
  }, [locationId]);

  const selected = records?.reservations.find((item) => item.id === reservationId);

  function chooseReservation(id: string) {
    keptReservation.current = id;
    const next = records?.reservations.find((item) => item.id === id);
    setReservationId(id);
    if (!next) return;
    setPhone(next.organizerPhone);
    setNotes(next.notes);
    setMoveDate(next.localDate);
    setMoveTime(next.localTime);
  }

  async function savePackage(event: FormEvent | undefined, item: ItPackage) {
    event?.preventDefault();
    if (busy) return;
    setBusy(true);
    const result = await saveItPackage({
      locationId,
      packageId: item.id,
      publicCode: item.publicCode,
      priceMinor: item.priceMinor,
      durationMinutes: item.durationMinutes,
      status: item.status,
    });
    setBusy(false);
    if (!result.ok) {
      fail(result);
      return;
    }
    toast(`${item.name} gespeichert.`);
    await reload();
  }

  async function saveResource(event: FormEvent | undefined, item: ItResource) {
    event?.preventDefault();
    if (busy) return;
    setBusy(true);
    const result = await saveItResource({
      locationId,
      resourceId: item.id,
      name: item.name,
      capacityChildren: item.capacityChildren,
      status: item.status,
    });
    setBusy(false);
    if (!result.ok) {
      fail(result);
      return;
    }
    toast("Ressource gespeichert.");
    await reload();
  }

  async function saveCombination(event: FormEvent | undefined, item: ItCombination) {
    event?.preventDefault();
    if (busy || item.resourceIds.length === 0) return;
    setBusy(true);
    const result = await saveItCombination({
      locationId,
      combinationId: item.id,
      name: item.name,
      minChildren: item.minChildren,
      maxChildren: item.maxChildren,
      maxAdults: item.maxAdults,
      status: item.status,
      resourceIds: item.resourceIds,
    });
    setBusy(false);
    if (!result.ok) {
      fail(result);
      return;
    }
    toast("Kombination gespeichert.");
    await reload();
  }

  async function saveClosure(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    setBusy(true);
    const result = await addItClosure({ locationId, ...closure });
    setBusy(false);
    if (!result.ok) {
      fail(result);
      return;
    }
    toast("Schließzeit gespeichert.");
    setClosure({ startsOn: closure.startsOn, endsOn: closure.endsOn, reason: "" });
    await reload();
  }

  async function saveSlug(event?: FormEvent) {
    event?.preventDefault();
    if (busy) return;
    setBusy(true);
    const result = await saveItVenue({ locationId, publicSlug: slug.trim() });
    setBusy(false);
    if (!result.ok) {
      fail(result);
      return;
    }
    toast("Slug gespeichert.");
    await reload();
  }

  async function saveContact(event?: FormEvent) {
    event?.preventDefault();
    if (!selected || busy) return;
    setBusy(true);
    const result = await saveReservationContact({
      reservationId: selected.id,
      expectedVersion: selected.version,
      organizerPhone: phone,
      notes,
    });
    setBusy(false);
    if (!result.ok) {
      fail(result);
      await reload();
      return;
    }
    toast("Telefon und Notiz gespeichert.");
    await reload();
  }

  async function moveReservation(event?: FormEvent) {
    event?.preventDefault();
    if (!selected || busy) return;
    setBusy(true);
    const result = await rescheduleItReservation({
      reservationId: selected.id,
      expectedVersion: selected.version,
      localDate: moveDate,
      localTime: moveTime,
    });
    setBusy(false);
    if (!result.ok) {
      fail(result);
      await reload();
      return;
    }
    toast("Reservierung verschoben.");
    await reload();
  }

  async function cancelReservation() {
    if (!selected || busy) return;
    setBusy(true);
    const result = await cancelItReservation({
      reservationId: selected.id,
      expectedVersion: selected.version,
    });
    setBusy(false);
    if (!result.ok) {
      fail(result);
      await reload();
      return;
    }
    toast("Reservierung storniert.");
    await reload();
  }

  function beginPackageEdit(id: string) {
    if (records) setPackages(records.packages);
    setPackageEditId(id);
  }

  function cancelPackageEdit() {
    if (records) setPackages(records.packages);
    setPackageEditId(null);
  }

  function beginResourceEdit(id: string) {
    if (records) setResources(records.resources);
    setResourceEditId(id);
  }

  function cancelResourceEdit() {
    if (records) setResources(records.resources);
    setResourceEditId(null);
  }

  const packageColumns: DataColumn<ItPackage>[] = [
    { id: "name", label: "Name", kind: "text", raw: (row) => row.name, text: (row) => row.name, render: (row) => <RecordRead><strong>{row.name}</strong></RecordRead> },
    {
      id: "code",
      label: "Öffentlicher Code",
      kind: "text",
      raw: (row) => row.publicCode ?? "",
      text: (row) => row.publicCode ?? "",
      render: (row) => packageEditId === row.id ? (
        <input
          className="it-record-cell"
          aria-label={`Öffentlicher Code ${row.name}`}
          value={row.publicCode ?? ""}
          onChange={(event) => setPackages((current) => current.map((item) => item.id === row.id ? { ...item, publicCode: event.target.value || null } : item))}
        />
      ) : <RecordRead>{row.publicCode || "—"}</RecordRead>,
    },
    {
      id: "price",
      label: "Preis in Cent",
      kind: "number",
      raw: (row) => row.priceMinor,
      text: (row) => String(row.priceMinor),
      render: (row) => packageEditId === row.id ? (
        <input
          className="it-record-cell"
          aria-label={`Preis ${row.name} in Cent`}
          inputMode="numeric"
          value={String(row.priceMinor)}
          onChange={(event) => setPackages((current) => current.map((item) => item.id === row.id ? { ...item, priceMinor: digits(event.target.value) } : item))}
        />
      ) : <RecordRead>{euro(row.priceMinor, row.currency)}</RecordRead>,
    },
    {
      id: "duration",
      label: "Dauer in Minuten",
      kind: "number",
      raw: (row) => row.durationMinutes,
      text: (row) => String(row.durationMinutes),
      render: (row) => packageEditId === row.id ? (
        <input
          className="it-record-cell"
          aria-label={`Dauer ${row.name}`}
          inputMode="numeric"
          value={String(row.durationMinutes)}
          onChange={(event) => setPackages((current) => current.map((item) => item.id === row.id ? { ...item, durationMinutes: digits(event.target.value) } : item))}
        />
      ) : <RecordRead>{String(row.durationMinutes)}</RecordRead>,
    },
    {
      id: "active",
      label: "Aktiv",
      kind: "boolean",
      raw: (row) => row.status === "active",
      text: (row) => row.status === "active" ? "Aktiv" : "Inaktiv",
      render: (row) => packageEditId === row.id ? (
        <RecordRead>
          <input
            className="it-record-check"
            type="checkbox"
            aria-label={`${row.name} aktiv`}
            checked={row.status === "active"}
            onChange={(event) => setPackages((current) => current.map((item) => item.id === row.id ? { ...item, status: event.target.checked ? "active" : "inactive" } : item))}
          />
        </RecordRead>
      ) : <RecordRead>{row.status === "active" ? "Aktiv" : "Inaktiv"}</RecordRead>,
    },
  ];

  const resourceColumns: DataColumn<ItResource>[] = [
    {
      id: "name",
      label: "Name",
      kind: "text",
      raw: (row) => row.name,
      text: (row) => row.name,
      render: (row) => resourceEditId === row.id ? (
        <input
          className="it-record-cell"
          aria-label={`Ressource ${row.name}`}
          value={row.name}
          onChange={(event) => setResources((current) => current.map((item) => item.id === row.id ? { ...item, name: event.target.value } : item))}
        />
      ) : <RecordRead><strong>{row.name}</strong></RecordRead>,
    },
    {
      id: "places",
      label: "Kinderplätze",
      kind: "number",
      raw: (row) => row.capacityChildren,
      text: (row) => String(row.capacityChildren),
      render: (row) => resourceEditId === row.id ? (
        <input
          className="it-record-cell"
          inputMode="numeric"
          aria-label={`Kinderplätze ${row.name}`}
          value={String(row.capacityChildren)}
          onChange={(event) => setResources((current) => current.map((item) => item.id === row.id ? { ...item, capacityChildren: digits(event.target.value) } : item))}
        />
      ) : <RecordRead>{String(row.capacityChildren)}</RecordRead>,
    },
    {
      id: "active",
      label: "Aktiv",
      kind: "boolean",
      raw: (row) => row.status === "active",
      text: (row) => row.status === "active" ? "Aktiv" : "Inaktiv",
      render: (row) => resourceEditId === row.id ? (
        <RecordRead>
          <input
            className="it-record-check"
            type="checkbox"
            aria-label={`${row.name} aktiv`}
            checked={row.status === "active"}
            onChange={(event) => setResources((current) => current.map((item) => item.id === row.id ? { ...item, status: event.target.checked ? "active" : "inactive" } : item))}
          />
        </RecordRead>
      ) : <RecordRead>{row.status === "active" ? "Aktiv" : "Inaktiv"}</RecordRead>,
    },
  ];

  return (
    <div className="it-records">
      <div className="it-records-scope">
        <GlideSelect
          options={locations.map((location) => ({ value: location.id, label: location.name }))}
          value={locationId}
          onChange={onLocationChange}
          showTags={false}
          variant="button"
          size="md"
          ariaLabel="Standort"
        />
        <p className="work-block-note">Fester Katalog. Audit, Einwilligungen, Zeitbuchungen, Club-Punkte, Zahlungsdaten und Zugangsgeheimnisse werden hier nicht geändert. Es gibt kein Löschen beliebiger Zeilen.</p>
      </div>
      {failed ? (
        <div className="empty-state"><h3>Die Stammdaten sind nicht erreichbar.</h3></div>
      ) : null}
      {!records && !failed ? (
        <div className="empty-state"><h3>Die Stammdaten werden geladen.</h3></div>
      ) : null}
      {records ? (
        <>
          <Block
            title="Pakete"
            count={packages.length}
            note="Preis in ganzen Cent. Comfort und Deluxe tragen die öffentlichen Codes comfort und deluxe."
          >
            <DataTable
              rows={packages}
              columns={packageColumns}
              rowKey={(row) => row.id}
              query=""
              onQueryChange={keepRows}
              initialSort={{ id: "name", direction: "asc" }}
              empty={<div className="empty-state"><h3>Keine Pakete.</h3></div>}
              actions={(item) => packageEditId === item.id ? (
                <>
                  <ActionButton action="cancel" disabled={busy} onClick={cancelPackageEdit} />
                  <ActionButton action="save" disabled={busy} onClick={() => void savePackage(undefined, item)} />
                </>
              ) : (
                <ActionButton action="edit" disabled={busy} onClick={() => beginPackageEdit(item.id)} />
              )}
            />
          </Block>

          <Block
            title="Ressourcen"
            count={resources.length}
            actions={resources.length > 0 ? <ListSearch query={resourceQuery} onChange={setResourceQuery} /> : undefined}
          >
            <DataTable
              rows={resources}
              columns={resourceColumns}
              rowKey={(row) => row.id}
              query={resourceQuery}
              onQueryChange={setResourceQuery}
              initialSort={{ id: "name", direction: "asc" }}
              empty={<div className="empty-state"><h3>Keine Ressourcen.</h3></div>}
              actions={(item) => resourceEditId === item.id ? (
                <>
                  <ActionButton action="cancel" disabled={busy} onClick={cancelResourceEdit} />
                  <ActionButton action="save" disabled={busy} onClick={() => void saveResource(undefined, item)} />
                </>
              ) : (
                <ActionButton action="edit" disabled={busy} onClick={() => beginResourceEdit(item.id)} />
              )}
            />
          </Block>

          <Block title="Kombinationen" count={combinations.length}>
            {combinations.length === 0 ? <div className="empty-state"><h3>Keine Kombinationen.</h3></div> : null}
            {combinations.map((item) => (
              <form className="it-record-form" key={item.id} onSubmit={(event) => void saveCombination(event, item)}>
                <div className="it-record-fields">
                  <label className="field-label">Name
                    <input aria-label={`Kombination ${item.name}`} value={item.name} onChange={(event) => setCombinations((current) => current.map((row) => row.id === item.id ? { ...row, name: event.target.value } : row))} />
                  </label>
                  <label className="field-label">Kinder von
                    <input inputMode="numeric" aria-label={`Kinder von ${item.name}`} value={String(item.minChildren)} onChange={(event) => setCombinations((current) => current.map((row) => row.id === item.id ? { ...row, minChildren: digits(event.target.value) } : row))} />
                  </label>
                  <label className="field-label">Kinder bis
                    <input inputMode="numeric" aria-label={`Kinder bis ${item.name}`} value={String(item.maxChildren)} onChange={(event) => setCombinations((current) => current.map((row) => row.id === item.id ? { ...row, maxChildren: digits(event.target.value) } : row))} />
                  </label>
                  <label className="field-label">Erwachsene bis
                    <input inputMode="numeric" aria-label={`Erwachsene bis ${item.name}`} value={String(item.maxAdults)} onChange={(event) => setCombinations((current) => current.map((row) => row.id === item.id ? { ...row, maxAdults: digits(event.target.value) } : row))} />
                  </label>
                  <fieldset className="it-checks it-record-span">
                    <legend>Tische</legend>
                    {resources.map((resource) => (
                      <label key={resource.id}>
                        <input
                          type="checkbox"
                          checked={item.resourceIds.includes(resource.id)}
                          onChange={(event) => setCombinations((current) => current.map((row) => {
                            if (row.id !== item.id) return row;
                            const resourceIds = event.target.checked
                              ? [...row.resourceIds, resource.id]
                              : row.resourceIds.filter((id) => id !== resource.id);
                            return { ...row, resourceIds };
                          }))}
                        />
                        {resource.name}
                      </label>
                    ))}
                  </fieldset>
                </div>
                <div className="it-record-actions">
                  <FormSubmit action="save" disabled={busy || item.resourceIds.length === 0} />
                </div>
              </form>
            ))}
          </Block>

          <Block
            title="Schließzeiten"
            count={records.closures.length}
            actions={records.closures.length > 0 ? <ListSearch query={closureQuery} onChange={setClosureQuery} /> : undefined}
          >
            <form className="it-record-form" onSubmit={saveClosure}>
              <div className="it-record-fields">
                <label className="field-label">Von
                  <input type="date" required aria-label="Schließzeit von" value={closure.startsOn} onChange={(event) => setClosure((current) => ({ ...current, startsOn: event.target.value }))} />
                </label>
                <label className="field-label">Bis
                  <input type="date" required aria-label="Schließzeit bis" value={closure.endsOn} onChange={(event) => setClosure((current) => ({ ...current, endsOn: event.target.value }))} />
                </label>
                <label className="field-label">Grund
                  <input required aria-label="Grund der Schließzeit" value={closure.reason} onChange={(event) => setClosure((current) => ({ ...current, reason: event.target.value }))} />
                </label>
              </div>
              <div className="it-record-actions">
                <FormSubmit action="add" variant="dark" label="Schließzeit hinzufügen" disabled={busy} />
              </div>
            </form>
            <div className="it-record-list">
              <DataTable
                rows={records.closures}
                columns={closureColumns}
                rowKey={(row) => row.id}
                query={closureQuery}
                onQueryChange={setClosureQuery}
                empty={<div className="empty-state"><h3>Keine Schließzeit.</h3></div>}
              />
            </div>
          </Block>

          <Block
            title="Veröffentlichter Slug"
            note="Sichtbar ist nur der öffentliche Slug. Ein Standortschlüssel wird hier nicht angezeigt. Eine Venue-Regel wird von diesem Bildschirm nicht veröffentlicht."
          >
            {records.venue ? (
              <form className="it-record-form" onSubmit={saveSlug}>
                <div className="it-record-fields">
                  <label className="field-label">Slug
                    <input aria-label="Veröffentlichter Slug" value={slug} onChange={(event) => setSlug(event.target.value)} />
                  </label>
                  <label className="field-label">Status
                    <span className="it-record-value">{recordStatus[records.venue.status] ?? records.venue.status}</span>
                  </label>
                </div>
                <div className="it-record-actions">
                  <FormSubmit action="save" label="Slug speichern" disabled={busy} />
                </div>
              </form>
            ) : (
              <div className="empty-state"><h3>Kein veröffentlichter Standort.</h3></div>
            )}
          </Block>

          <Block
            title="Reservierungen"
            count={records.reservationsDenied ? undefined : records.reservations.length}
            note="Telefon und Notiz gehen über den Buchungsservice. Stornieren und Verschieben bleiben dort. Andere Felder bleiben unverändert."
            controls={!records.reservationsDenied && records.reservations.length > 0 ? (
              <GlideSelect
                options={records.reservations.map((item) => ({ value: item.id, label: reservationLabel(item) }))}
                value={reservationId}
                onChange={chooseReservation}
                showTags={false}
                variant="button"
                size="md"
                menuWidth={420}
                ariaLabel="Reservierung"
              />
            ) : undefined}
          >
            {records.reservationsDenied ? <div className="empty-state"><h3>Reservierungen sind für diese Rolle nicht freigegeben.</h3></div> : null}
            {!records.reservationsDenied && records.reservations.length === 0 ? <div className="empty-state"><h3>Keine Reservierung im geladenen Zeitraum.</h3></div> : null}
            {selected && !records.reservationsDenied ? (
              <form className="it-record-form" onSubmit={saveContact}>
                <div className="it-record-fields">
                  <label className="field-label">Telefon
                    <input aria-label="Telefon" value={phone} onChange={(event) => setPhone(event.target.value)} />
                  </label>
                  <label className="field-label">Notiz
                    <input aria-label="Notiz" value={notes} onChange={(event) => setNotes(event.target.value)} />
                  </label>
                </div>
                <div className="it-record-actions">
                  <FormSubmit action="save" label="Telefon und Notiz speichern" disabled={busy} />
                </div>
              </form>
            ) : null}
            {selected && !records.reservationsDenied && (selected.status === "confirmed" || selected.status === "requested") ? (
              <form className="it-record-form" onSubmit={moveReservation}>
                <div className="it-record-fields">
                  <label className="field-label">Neues Datum
                    <input type="date" required value={moveDate} onChange={(event) => setMoveDate(event.target.value)} />
                  </label>
                  <label className="field-label">Neue Uhrzeit
                    <input required aria-label="Neue Uhrzeit" value={moveTime} onChange={(event) => setMoveTime(event.target.value)} pattern="\d{2}:\d{2}" />
                  </label>
                </div>
                <div className="it-record-actions">
                  <FormSubmit action="reschedule" disabled={busy} />
                  <ActionButton action="cancelReservation" disabled={busy} onClick={() => void cancelReservation()} />
                </div>
              </form>
            ) : null}
          </Block>
        </>
      ) : null}
    </div>
  );
}
