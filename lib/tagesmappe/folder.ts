import { startsWithin, windowLabel, windowsFor, type BookingKind } from "../booking/slots";

export type FolderSource = "live" | "example";

export type FolderBooking = {
  id: string;
  reference: string;
  name: string;
  time: string;
  children: number;
  toddlers: number;
  adults: number;
  honoree: string;
  adultFlatRate: boolean;
  packageName: string;
  tables: readonly string[];
  kind: BookingKind;
  status: string;
};

export type OverviewRow = {
  time: string;
  name: string;
  counts: string;
};

export type OverviewPage = {
  kind: "overview";
  title: string;
  rows: OverviewRow[];
  emptyLabel: string | null;
};

export type PartyPage = {
  kind: "party";
  title: string;
  reference: string;
  when: string;
  party: string;
  details: string[];
  guests: number;
  coupons: string | null;
  note: string;
};

export type TablePlanRow = {
  table: string;
  honoree: string;
  packageName: string;
  counts: string;
  extra: string;
};

export type TablePlanPage = {
  kind: "tables";
  title: string;
  rows: TablePlanRow[];
  emptyLabel: string | null;
};

export type FolderPage = OverviewPage | PartyPage | TablePlanPage;

export type Tagesmappe = {
  dateIso: string;
  dateLabel: string;
  source: FolderSource;
  pages: FolderPage[];
};

export const handwritingNote =
  "Auf dem Ausdruck: Platz für handschriftliche Anpassungen, Coupon-Ausgabe und Abrechnung.";

const exampleDate = "2026-10-29";

export const exampleBookings: readonly FolderBooking[] = [
  {
    id: "example-mueller",
    reference: "B-1024",
    name: "Familie Müller",
    time: "14:30",
    children: 10,
    toddlers: 1,
    adults: 6,
    honoree: "Mia",
    adultFlatRate: true,
    packageName: "Deluxe",
    tables: ["Tisch 7"],
    kind: "birthday",
    status: "confirmed",
  },
  {
    id: "example-schmidt",
    reference: "B-1025",
    name: "Familie Schmidt",
    time: "14:30",
    children: 8,
    toddlers: 0,
    adults: 4,
    honoree: "Ben",
    adultFlatRate: false,
    packageName: "Comfort",
    tables: ["Tisch 3"],
    kind: "birthday",
    status: "confirmed",
  },
  {
    id: "example-weber",
    reference: "B-1026",
    name: "Familie Weber",
    time: "14:30",
    children: 12,
    toddlers: 2,
    adults: 5,
    honoree: "Lea",
    adultFlatRate: false,
    packageName: "Deluxe",
    tables: ["Tisch 10"],
    kind: "birthday",
    status: "confirmed",
  },
];

export function exampleTagesmappe(): Tagesmappe {
  return buildTagesmappe({
    dateIso: exampleDate,
    bookings: exampleBookings,
    source: "example",
  });
}

export function folderBookingFromView(row: {
  id: string;
  reference: string;
  name: string;
  time: string;
  type: string;
  packageName: string;
  childrenCount: number;
  toddlerCount?: number;
  adultCount: number;
  honoreeFirstName?: string;
  adultFlatRate?: boolean;
  tables: readonly string[];
  status: string;
}): FolderBooking {
  const haystack = `${row.type} ${row.packageName}`;
  return {
    id: row.id,
    reference: row.reference.trim() || "—",
    name: row.name.trim() || "—",
    time: row.time.trim() || "—",
    children: row.childrenCount,
    toddlers: row.toddlerCount ?? 0,
    adults: row.adultCount,
    honoree: row.honoreeFirstName?.trim() ?? "",
    adultFlatRate: row.adultFlatRate === true,
    packageName: row.packageName,
    tables: row.tables,
    kind: /geburtstag|comfort|deluxe/i.test(haystack) ? "birthday" : "group",
    status: row.status,
  };
}

export function buildTagesmappe(input: {
  dateIso: string;
  bookings: readonly FolderBooking[];
  source: FolderSource;
}): Tagesmappe {
  const active = input.bookings
    .filter((booking) => booking.status !== "cancelled")
    .slice()
    .sort((left, right) => left.time.localeCompare(right.time) || left.name.localeCompare(right.name, "de"));

  const pages: FolderPage[] = [];
  const windows = planWindows(input.dateIso, active);
  windows.forEach((window, index) => {
    const rows = tableRows(active, window);
    pages.push({
      kind: "tables",
      title: `Seite ${index + 1} – Tischplan ${window.label}`,
      rows,
      emptyLabel: rows.length === 0 ? "In diesem Fenster ist kein Tisch belegt." : null,
    });
  });
  if (pages.length === 0) {
    pages.push({
      kind: "tables",
      title: "Seite 1 – Tischplan",
      rows: [],
      emptyLabel: "Für diesen Tag gibt es keine Buchung.",
    });
  }

  active.forEach((booking, index) => {
    const number = pages.length + 1;
    const coupons = offersCoupons(booking.packageName) ? couponLine(booking.children) : null;
    pages.push({
      kind: "party",
      title: `Seite ${number} – ${booking.name}`,
      reference: booking.reference,
      when: whenLine(input.dateIso, booking),
      party: partyLine(booking),
      details: partyDetails(booking),
      guests: booking.children + booking.toddlers + booking.adults,
      coupons,
      note: handwritingNote,
    });
    void index;
  });

  return {
    dateIso: input.dateIso,
    dateLabel: formatFolderDate(input.dateIso),
    source: input.source,
    pages,
  };
}

export function folderMeta(folder: Tagesmappe): string {
  const count = folder.pages.length;
  const pages = count === 1 ? "1 Seite" : `${count} Seiten`;
  const origin = folder.source === "example" ? "aktuelle Beispielbuchungen" : "aktuelle Buchungen";
  return `${pages} · ${origin}`;
}

export function folderFootnote(source: FolderSource): string {
  if (source === "example") {
    return "Beispielbuchungen, keine echten Gäste. Der PDF-Download enthält dieselben Seiten und Platz zum Eintragen.";
  }
  return "Die Seiten entstehen aus den Buchungen dieses Tages. Der PDF-Download enthält zusätzlich Platz für Anpassungen, Coupon-Ausgabe und Abrechnung.";
}

export function folderFileName(folder: Tagesmappe): string {
  const safe = /^\d{4}-\d{2}-\d{2}$/.test(folder.dateIso) ? folder.dateIso : "tag";
  return `Tagesmappe-${safe}.pdf`;
}

export function formatFolderDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export function formatGeneratedAt(now: Date): string {
  const parts = new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("day")}.${value("month")}.${value("year")}, ${value("hour")}:${value("minute")}`;
}

function packageLabel(name: string): string {
  if (/deluxe/i.test(name)) return "Deluxe";
  if (/comfort/i.test(name)) return "Comfort";
  const trimmed = name.trim();
  return trimmed.length > 0 ? trimmed : "ohne Paket";
}

function offersCoupons(packageName: string): boolean {
  return /deluxe/i.test(packageName);
}

function couponLine(children: number): string {
  const noun = children === 1 ? "Essenscoupon" : "Essenscoupons";
  return `${children} ${noun} vorgesehen · Auswahl vor Ort`;
}

function partyLine(booking: FolderBooking): string {
  const toddlers = booking.toddlers > 0 ? ` · ${people(booking.toddlers, "Kleinkind", "Kleinkinder")}` : "";
  return `${people(booking.children, "Kind", "Kinder")}${toddlers} · ${people(booking.adults, "Erwachsener", "Erwachsene")} · ${packageLabel(booking.packageName)}`;
}

function partyDetails(booking: FolderBooking): string[] {
  return [
    `Buchung ${booking.reference}`,
    booking.honoree ? `Geburtstagskind ${booking.honoree}` : "",
    `Beginn ${booking.time}`,
    tableLabel(booking.tables),
    booking.adultFlatRate ? "Erwachsenenzusatz ja" : "Erwachsenenzusatz nein",
  ].filter((line) => line.length > 0);
}

function planWindows(dateIso: string, bookings: readonly FolderBooking[]): { label: string; start: string; end: string }[] {
  const birthday = windowsFor(dateIso, "birthday").map((window) => ({
    label: windowLabel(window),
    start: window.start,
    end: window.end,
  }));
  const group = windowsFor(dateIso, "group").map((window) => ({
    label: windowLabel(window),
    start: window.start,
    end: window.end,
  }));
  const used = [...birthday];
  if (bookings.some((booking) => booking.kind === "group") && group[0] && !used.some((window) => window.start === group[0]?.start)) {
    used.unshift(group[0]);
  }
  return used;
}

function tableRows(
  bookings: readonly FolderBooking[],
  window: { start: string; end: string },
): TablePlanRow[] {
  const rows: TablePlanRow[] = [];
  for (const booking of bookings) {
    if (!startsWithin(booking.time, window) && booking.time !== window.start) continue;
    const tables = booking.tables.length > 0 ? booking.tables : ["ohne Tisch"];
    for (const table of tables) {
      rows.push({
        table,
        honoree: booking.honoree || booking.name,
        packageName: packageLabel(booking.packageName),
        counts: `${booking.children} K · ${booking.toddlers} KK · ${booking.adults} E`,
        extra: booking.adultFlatRate ? "Zusatz" : "—",
      });
    }
  }
  return rows.sort((left, right) => left.table.localeCompare(right.table, "de", { numeric: true }));
}

function people(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function whenLine(dateIso: string, booking: FolderBooking): string {
  const match = windowsFor(dateIso, booking.kind).find((window) => startsWithin(booking.time, window));
  const span = match ? windowLabel(match) : booking.time;
  return `${span} · ${tableLabel(booking.tables)}`;
}

function tableLabel(tables: readonly string[]): string {
  const names = tables.map((table) => table.trim()).filter((table) => table.length > 0);
  return names.length > 0 ? names.join(", ") : "ohne Tisch";
}
