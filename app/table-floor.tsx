"use client";

import { useEffect, useState } from "react";
import { Block } from "@/components/ui/block";
import { GlideSelect } from "@/components/ui/glide-select";
import { formatDayLabel } from "@/lib/booking/period";
import { planSeating, visitInterval, type SeatModule } from "@/lib/booking/seating";
import { windowLabel, windowsFor, type BookingKind } from "@/lib/booking/slots";
import {
  placeBookings,
  roomMarks,
  seatTone,
  tableIndex,
  tableRef,
  tableSeats,
  type FloorBooking,
  type TableModule,
} from "@/lib/booking/tables";

const floorZone = "Europe/Berlin";
const visitMinutes = 120;

const kinds: Array<{ value: BookingKind; label: string }> = [
  { value: "group", label: "Gruppen" },
  { value: "birthday", label: "Geburtstage" },
];

export function TableFloor({
  dates,
  defaultDay,
  bookings,
}: {
  dates: string[];
  defaultDay: string;
  bookings: Array<FloorBooking & { date: string }>;
}) {
  const [day, setDay] = useState(defaultDay);
  const [kind, setKind] = useState<BookingKind>("birthday");
  const [windowStart, setWindowStart] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const datesKey = dates.join("|");

  useEffect(() => {
    setDay(defaultDay);
  }, [defaultDay, datesKey]);

  if (dates.length === 0) return null;
  const current = dates.includes(day) ? day : dates[0]!;
  const windows = windowsFor(current, kind);
  const active = windows.find((item) => item.start === windowStart) ?? windows[0] ?? null;
  const dayBookings = bookings.filter((booking) => booking.date === current);
  const placed = active
    ? placeBookings(dayBookings, kind, active)
    : { byTable: new Map<number, FloorBooking[]>(), unmatched: [] };
  const unknown = placed.unmatched.flatMap((booking) =>
    booking.tables
      .filter((name) => tableIndex(name) === null)
      .map((name) => `${booking.name}: ${name}`),
  );
  const visible = uniqueBookings(placed.byTable, placed.unmatched);
  const corner = cornerNote(current, visible);
  const notes = [
    corner,
    unknown.length > 0 ? `Ohne Platz im Plan: ${unknown.join(" · ")}` : null,
  ].filter((line): line is string => line !== null);
  const selectedSeat = tableSeats.find((seat) => seat.id === selectedId) ?? null;
  const selectedBookings = selectedSeat ? placed.byTable.get(selectedSeat.id) ?? [] : [];
  const selectedTone = seatTone(selectedBookings);

  return (
    <Block
      className="floor-block"
      title="Tischauslastung mit Plan"
      columns={2}
      controls={
        <>
          <GlideSelect
            ariaLabel="Anlass"
            options={kinds}
            value={kind}
            showTags={false}
            size="md"
            variant="button"
            onChange={(value) => {
              if (value !== "group" && value !== "birthday") return;
              setKind(value);
              setWindowStart(null);
            }}
          />
          {windows.length === 0 ? (
            <p className="floor-note">An diesem Tag gibt es kein Gruppenfenster.</p>
          ) : (
            <GlideSelect
              ariaLabel="Zeitfenster"
              options={windows.map((item) => ({ value: item.start, label: windowLabel(item) }))}
              value={active?.start ?? ""}
              showTags={false}
              size="md"
              variant="button"
              onChange={(value) => {
                if (windows.some((item) => item.start === value)) setWindowStart(value);
              }}
            />
          )}
          <GlideSelect
            ariaLabel="Tag"
            options={dates.map((date) => ({ value: date, label: formatDayLabel(date) }))}
            value={current}
            showTags={false}
            size="md"
            variant="button"
            onChange={(next) => {
              if (dates.includes(next)) setDay(next);
            }}
          />
        </>
      }
      note={notes.length > 0 ? notes.join(" ") : undefined}
    >
      <div className="floor-plan" role="group" aria-label={`Saalplan am ${formatDayLabel(current)}`}>
          {roomMarks.map((mark) => (
            <span
              key={mark.id}
              className={`room-mark ${mark.kind}`}
              style={{ left: `${mark.x}%`, top: `${mark.y}%`, width: `${mark.w}%`, height: `${mark.h}%` }}
              aria-hidden={mark.kind === "aquarium" ? undefined : true}
            >
              {mark.kind === "aquarium" ? <span>Aquarium</span> : null}
            </span>
          ))}
          {tableSeats.map((seat) => {
            const occupants = placed.byTable.get(seat.id) ?? [];
            const tone = seatTone(occupants);
            const names = occupants.map((booking) => booking.name).join(", ");
            const state = tone === "free" ? "frei" : tone === "reserved" ? "reserviert" : "gebucht";
            const selected = selectedId === seat.id;
            const modules = [...seat.modules].reverse();
            return (
              <button
                key={seat.id}
                type="button"
                className={`table-tile${selected ? " selected" : ""}`}
                style={{ left: `${seat.x}%`, top: `${seat.y}%`, width: `${seat.w}%`, height: `${seat.h}%` }}
                aria-pressed={selected}
                aria-controls="floor-booking"
                onClick={() => setSelectedId(selected ? null : seat.id)}
              >
                <span className="table-modules" aria-hidden="true">
                  {modules.map((module) => (
                    <span
                      key={module.index}
                      className={`table-module ${moduleFill(seat.id, module, occupants)}`}
                      style={{ flexGrow: module.seats }}
                    />
                  ))}
                </span>
                <strong>T{seat.id}</strong>
                <span className="table-seats">{seat.seats}</span>
                <span className="sr-only">{`${modulePhrase(seat.modules)}, ${state}${names ? `, ${names}` : ""}`}</span>
              </button>
            );
          })}
      </div>
      <div className="floor-aside">
      <div className="floor-key">
        <span className="floor-swatch six">6er</span>
        <span className="floor-swatch ten">9/10</span>
        <span className="floor-swatch reserved">Reserviert</span>
        <span className="floor-swatch booked">Gebucht</span>
      </div>
      <div className="floor-detail" id="floor-booking" aria-live="polite">
          {selectedSeat ? (
            <>
              <h3>T{selectedSeat.id}</h3>
              <p>{seatPhrase(selectedSeat)} · {selectedTone === "free" ? "Frei" : selectedTone === "reserved" ? "Reserviert" : "Gebucht"}</p>
              {selectedBookings.length === 0 ? (
                <p>In diesem Fenster ist der Tisch nicht vergeben.</p>
              ) : selectedBookings.map((booking) => (
                <article key={booking.id}>
                  <strong>{booking.name}</strong>
                  <span>{booking.time} Uhr · {booking.type}</span>
                  {booking.detail && <span>{booking.detail}</span>}
                </article>
              ))}
            </>
          ) : (
            <p>Tisch antippen, um die Buchung in diesem Fenster zu sehen.</p>
          )}
      </div>
      </div>
    </Block>
  );
}

function uniqueBookings(byTable: Map<number, FloorBooking[]>, unmatched: FloorBooking[]): FloorBooking[] {
  const byId = new Map<string, FloorBooking>();
  for (const booking of [...unmatched, ...byTable.values()].flat()) byId.set(booking.id, booking);
  return [...byId.values()];
}

function childrenOf(booking: FloorBooking): number | null {
  if (typeof booking.childrenCount === "number" && booking.childrenCount > 0) return booking.childrenCount;
  const match = /(\d+)\s+Kinder/.exec(booking.detail ?? "");
  if (!match) return null;
  const count = Number(match[1]);
  return count > 0 ? count : null;
}

function heldModules(names: readonly string[]): SeatModule[] {
  const modules: SeatModule[] = [];
  for (const name of names) {
    const ref = tableRef(name);
    if (!ref) continue;
    if (ref.module !== null) {
      modules.push({ table: ref.table, module: ref.module });
      continue;
    }
    const seat = tableSeats.find((item) => item.id === ref.table);
    for (const module of seat?.modules ?? []) modules.push({ table: ref.table, module: module.index });
  }
  return modules;
}

function cornerNote(serviceDate: string, bookings: FloorBooking[]): string | null {
  if (bookings.length === 0) return null;
  const parties = [];
  for (const booking of bookings) {
    const children = childrenOf(booking);
    const interval = visitInterval(serviceDate, booking.time, visitMinutes, floorZone);
    if (children === null || !interval) return null;
    parties.push({
      id: booking.id,
      children,
      start: interval.start,
      end: interval.end,
      modules: heldModules(booking.tables),
      revise: false,
    });
  }
  const plan = planSeating({
    serviceDate,
    timeZone: floorZone,
    now: new Date().toISOString(),
    parties,
  });
  if (plan.suggestions.length === 0) return null;
  const title = plan.suggestions.length === 1 ? "Übergang vor Ort prüfen" : "Übergänge vor Ort prüfen";
  return `${title}: ${plan.suggestions.join(" und ")}`;
}

function modulePhrase(modules: TableModule[]): string {
  if (modules.length < 2) return `${modules[0]?.seats ?? 0} Plätze`;
  const parts = [...modules].sort((left, right) => left.index - right.index).map((module) => module.seats);
  const total = parts.reduce((sum, seats) => sum + seats, 0);
  return `${parts.join(" plus ")} Plätze, zusammen ${total}`;
}

function seatPhrase(seat: { seats: number; modules: TableModule[] }): string {
  if (seat.modules.length < 2) return `${seat.seats} Plätze`;
  const parts = [...seat.modules].sort((left, right) => left.index - right.index).map((module) => module.seats);
  return `${seat.seats} Plätze · ${parts.join(" + ")}`;
}

function moduleFill(tableId: number, module: TableModule, occupants: FloorBooking[]): string {
  const holders = occupants.filter((booking) =>
    booking.tables.some((name) => {
      const ref = tableRef(name);
      if (!ref || ref.table !== tableId) return false;
      return ref.module === null || ref.module === module.index;
    }),
  );
  if (holders.length === 0) return module.tone;
  return seatTone(holders);
}
