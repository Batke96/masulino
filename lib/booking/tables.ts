import type { BookingKind, TimeWindow } from "./slots";
import { startsWithin } from "./slots";

export type TableModule = {
  /** 1-based, from the bottom of the group upward. */
  index: number;
  seats: number;
  tone: "yellow" | "orange";
};

export type TableSeat = {
  id: number;
  seats: number;
  x: number;
  y: number;
  w: number;
  h: number;
  modules: TableModule[];
};

const yellow = (index: number): TableModule => ({ index, seats: 6, tone: "yellow" });
const orange = (index: number, seats: number): TableModule => ({ index, seats, tone: "orange" });

/**
 * Wiesbaden floor, plan 6.1. Positions are percentages of the room.
 * Modules run from the bottom edge upward. T7 and T14 count the orange module as 9.
 */
export const tableSeats: TableSeat[] = [
  { id: 1, seats: 10, x: 19.2, y: 22.7, w: 4.5, h: 20.5, modules: [orange(1, 10)] },
  { id: 2, seats: 12, x: 30.8, y: 22.6, w: 4.3, h: 25.8, modules: [yellow(1), yellow(2)] },
  { id: 3, seats: 10, x: 42.2, y: 22.6, w: 4.5, h: 20.6, modules: [orange(1, 10)] },
  { id: 4, seats: 18, x: 54.3, y: 10.1, w: 4.3, h: 38.5, modules: [yellow(1), yellow(2), yellow(3)] },
  { id: 5, seats: 18, x: 65.8, y: 10.1, w: 4.3, h: 38.7, modules: [yellow(1), yellow(2), yellow(3)] },
  { id: 6, seats: 18, x: 77.1, y: 10.1, w: 4.2, h: 38.6, modules: [yellow(1), yellow(2), yellow(3)] },
  { id: 7, seats: 15, x: 84.9, y: 56.5, w: 4.5, h: 33.4, modules: [orange(1, 9), yellow(2)] },
  { id: 8, seats: 12, x: 74.5, y: 63.6, w: 4.2, h: 26.3, modules: [yellow(1), yellow(2)] },
  { id: 9, seats: 12, x: 63.2, y: 63.6, w: 4.2, h: 26.2, modules: [yellow(1), yellow(2)] },
  { id: 10, seats: 12, x: 51.8, y: 63.6, w: 4.2, h: 26.2, modules: [yellow(1), yellow(2)] },
  { id: 11, seats: 12, x: 40.2, y: 60.5, w: 4.3, h: 25.8, modules: [yellow(1), yellow(2)] },
  { id: 12, seats: 12, x: 29.0, y: 64.2, w: 4.3, h: 25.7, modules: [yellow(1), yellow(2)] },
  { id: 13, seats: 12, x: 17.7, y: 64.2, w: 4.3, h: 25.7, modules: [yellow(1), yellow(2)] },
  { id: 14, seats: 15, x: 6.3, y: 56.5, w: 4.5, h: 33.4, modules: [orange(1, 9), yellow(2)] },
];

export type RoomMark = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  kind: "column" | "bar" | "outline" | "wall" | "aquarium";
};

/** Orientation only. These marks do not take seats. */
export const roomMarks: RoomMark[] = [
  { id: "wall-right", x: 92.7, y: 12.2, w: 4.0, h: 83.5, label: "Wand", kind: "wall" },
  { id: "wall-bottom", x: 2.9, y: 90.0, w: 93.8, h: 5.7, label: "Wand", kind: "wall" },
  { id: "outline", x: 85.6, y: 10.3, w: 6.4, h: 27.8, label: "Umriss", kind: "outline" },
  { id: "aquarium", x: 7.3, y: 14.5, w: 11.2, h: 20.8, label: "Aquarium", kind: "aquarium" },
  { id: "bar-1", x: 23.7, y: 18.4, w: 7.1, h: 3.3, label: "Balken", kind: "bar" },
  { id: "bar-2", x: 33.1, y: 18.0, w: 7.1, h: 3.8, label: "Balken", kind: "bar" },
  { id: "bar-3", x: 41.0, y: 17.9, w: 7.2, h: 3.7, label: "Balken", kind: "bar" },
  { id: "bar-4", x: 58.7, y: 6.8, w: 7.1, h: 3.4, label: "Balken", kind: "bar" },
  { id: "bar-5", x: 80.8, y: 6.8, w: 7.1, h: 3.5, label: "Balken", kind: "bar" },
  { id: "column-top", x: 42.0, y: 1.7, w: 2.4, h: 3.1, label: "Säule", kind: "column" },
  { id: "column-mid", x: 42.0, y: 43.6, w: 2.3, h: 3.6, label: "Säule", kind: "column" },
  { id: "column-bottom", x: 42.0, y: 86.4, w: 2.3, h: 3.6, label: "Säule", kind: "column" },
  { id: "column-left", x: 2.9, y: 86.4, w: 2.0, h: 3.7, label: "Säule", kind: "column" },
  { id: "column-right", x: 90.4, y: 86.2, w: 2.3, h: 3.9, label: "Säule", kind: "column" },
  { id: "column-aisle", x: 90.4, y: 43.6, w: 2.3, h: 3.5, label: "Säule", kind: "column" },
];

export function moduleResourceName(tableId: number, moduleIndex: number): string {
  return `Tisch ${tableId}.${moduleIndex}`;
}

export function floorModules(): Array<{ table: number; module: number; seats: number; name: string }> {
  return tableSeats.flatMap((seat) =>
    seat.modules.map((module) => ({
      table: seat.id,
      module: module.index,
      seats: module.seats,
      name: moduleResourceName(seat.id, module.index),
    })),
  );
}

export type FloorBooking = {
  id: string;
  name: string;
  time: string;
  type: string;
  status: string;
  tables: string[];
  detail?: string;
  childrenCount?: number;
};

const tableName = /^(?:tisch|t)\s*0*(\d{1,2})(?:\.0*(\d{1,2}))?$/i;

export function tableRef(name: string): { table: number; module: number | null } | null {
  const match = tableName.exec(name.trim());
  if (!match) return null;
  const table = Number(match[1]);
  const seat = tableSeats.find((item) => item.id === table);
  if (!seat) return null;
  if (match[2] === undefined) return { table, module: null };
  const module = Number(match[2]);
  if (!seat.modules.some((item) => item.index === module)) return null;
  return { table, module };
}

export function tableIndex(name: string): number | null {
  return tableRef(name)?.table ?? null;
}

export function tableGroupLabel(name: string): string {
  const ref = tableRef(name);
  if (!ref) return name.trim();
  return `Tisch ${ref.table}`;
}

export function groupTableNames(names: readonly string[]): string[] {
  const labels: string[] = [];
  for (const name of names) {
    const label = tableGroupLabel(name);
    if (!labels.includes(label)) labels.push(label);
  }
  return labels;
}

export function matchesKind(type: string, kind: BookingKind): boolean {
  if (kind === "birthday") return type === "Geburtstag";
  return type === "Gruppe";
}

export function placeBookings(
  bookings: FloorBooking[],
  kind: BookingKind,
  window: TimeWindow,
): { byTable: Map<number, FloorBooking[]>; unmatched: FloorBooking[] } {
  const byTable = new Map<number, FloorBooking[]>();
  const unmatched: FloorBooking[] = [];
  for (const booking of bookings) {
    if (!matchesKind(booking.type, kind) || !startsWithin(booking.time, window)) continue;
    const known = booking.tables.map(tableIndex).filter((index): index is number => index !== null);
    const unknown = booking.tables.filter((name) => tableIndex(name) === null);
    if (unknown.length > 0) unmatched.push(booking);
    for (const index of known) {
      const list = byTable.get(index) ?? [];
      list.push(booking);
      byTable.set(index, list);
    }
  }
  return { byTable, unmatched };
}

export function seatTone(bookings: FloorBooking[]): "free" | "reserved" | "booked" {
  if (bookings.length === 0) return "free";
  if (bookings.every((booking) => booking.status === "requested")) return "reserved";
  return "booked";
}

export const occupancyDayCount = 10;

export type OccupancyBooking = {
  date: string;
  time: string;
  type: string;
  tables: string[];
  children: number;
  adults: number;
};

export type OccupancyRow = {
  label: string;
  values: number[];
  people: number[];
  seats: number;
};

export type OccupancyHeatmap = {
  columns: string[];
  rows: OccupancyRow[];
  house: OccupancyRow;
};

function dayColumnLabel(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  const when = new Date(Date.UTC(year!, month! - 1, day!));
  const name = new Intl.DateTimeFormat("de-DE", { weekday: "short", timeZone: "UTC" }).format(when).replace(/\.$/, "");
  return `${name} ${day}.`;
}

function emptyDays(count: number): number[] {
  return Array.from({ length: count }, () => 0);
}

/** One column per day. A booking counts on its day, not across the hours of its window. */
export function tableOccupancyHeatmap(dates: readonly string[], bookings: OccupancyBooking[]): OccupancyHeatmap {
  const columns = dates.map(dayColumnLabel);
  const people = new Map<number, number[]>(tableSeats.map((seat) => [seat.id, emptyDays(dates.length)]));
  const housePeople = emptyDays(dates.length);
  const houseSeats = tableSeats.reduce((sum, seat) => sum + seat.seats, 0);
  dates.forEach((date, column) => {
    for (const booking of bookings) {
      if (booking.date !== date) continue;
      const party = Math.max(0, booking.children) + Math.max(0, booking.adults);
      if (party === 0) continue;
      const indexes = [...new Set(booking.tables.map(tableIndex).filter((index): index is number => index !== null))];
      if (indexes.length === 0) continue;
      for (const index of indexes) {
        const row = people.get(index);
        if (!row) continue;
        row[column] = (row[column] ?? 0) + party;
      }
      housePeople[column] = (housePeople[column] ?? 0) + party;
    }
  });
  const rows = tableSeats.map((seat) => {
    const booked = people.get(seat.id) ?? emptyDays(dates.length);
    return {
      label: `Tisch ${seat.id}`,
      seats: seat.seats,
      people: booked,
      values: booked.map((count) => (seat.seats > 0 ? count / seat.seats : 0)),
    };
  });
  const house = {
    label: "Alle Tische",
    seats: houseSeats,
    people: housePeople,
    values: housePeople.map((count) => (houseSeats > 0 ? count / houseSeats : 0)),
  };
  return { columns, rows, house };
}
