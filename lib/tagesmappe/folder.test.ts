import { describe, expect, it } from "vitest";
import {
  buildTagesmappe,
  exampleTagesmappe,
  folderBookingFromView,
  folderFileName,
  folderFootnote,
  folderMeta,
  type FolderBooking,
  type PartyPage,
  type TablePlanPage,
} from "./folder";

function party(pages: ReturnType<typeof exampleTagesmappe>["pages"], name: string): PartyPage {
  const found = pages.find((page) => page.kind === "party" && page.title.endsWith(name));
  if (!found || found.kind !== "party") throw new Error(`missing ${name}`);
  return found;
}

function tables(pages: ReturnType<typeof exampleTagesmappe>["pages"]): TablePlanPage {
  const found = pages.find((page) => page.kind === "tables");
  if (!found || found.kind !== "tables") throw new Error("missing tables");
  return found;
}

describe("example Tagesmappe", () => {
  const folder = exampleTagesmappe();

  it("starts with the table plan and then one sheet per booking", () => {
    expect(folder.dateIso).toBe("2026-10-29");
    expect(folder.dateLabel).toBe("29.10.2026");
    expect(folderMeta(folder)).toBe("4 Seiten · aktuelle Beispielbuchungen");
    expect(folderFileName(folder)).toBe("Tagesmappe-2026-10-29.pdf");
    expect(folder.pages.map((page) => page.title)).toEqual([
      "Seite 1 – Tischplan 14:30–19:00",
      "Seite 2 – Familie Müller",
      "Seite 3 – Familie Schmidt",
      "Seite 4 – Familie Weber",
    ]);
  });

  it("lists the three parties on the table plan", () => {
    expect(tables(folder.pages).rows).toEqual([
      { table: "Tisch 3", name: "Familie Schmidt", packageName: "Comfort", children: 8, toddlers: 0, adults: 4, adultFlatRate: false },
      { table: "Tisch 7", name: "Familie Müller", packageName: "Deluxe", children: 10, toddlers: 1, adults: 6, adultFlatRate: true },
      { table: "Tisch 10", name: "Familie Weber", packageName: "Deluxe", children: 12, toddlers: 2, adults: 5, adultFlatRate: false },
    ]);
  });

  it("prints the birthday window, the table and Deluxe coupons", () => {
    const mueller = party(folder.pages, "Familie Müller");
    expect(mueller.reference).toBe("B-1024");
    expect(mueller.window).toBe("14:30–19:00");
    expect(mueller.table).toBe("Tisch 7");
    expect(mueller.packageName).toBe("Deluxe");
    expect(mueller.adultFlatRate).toBe(true);
    expect(mueller.children).toBe(10);
    expect(mueller.toddlers).toBe(1);
    expect(mueller.adults).toBe(6);
    expect(mueller.honoree).toBe("Mia");
    expect(mueller.guests).toBe(17);
    expect(mueller.coupons).toBe("10 Essenscoupons vorgesehen · Auswahl vor Ort");

    const schmidt = party(folder.pages, "Familie Schmidt");
    expect(schmidt.reference).toBe("B-1025");
    expect(schmidt.window).toBe("14:30–19:00");
    expect(schmidt.table).toBe("Tisch 3");
    expect(schmidt.packageName).toBe("Comfort");
    expect(schmidt.coupons).toBeNull();

    const weber = party(folder.pages, "Familie Weber");
    expect(weber.coupons).toBe("12 Essenscoupons vorgesehen · Auswahl vor Ort");
    expect(weber.note).toContain("Coupon-Ausgabe");
  });
});

describe("buildTagesmappe", () => {
  const base: FolderBooking = {
    id: "1",
    reference: "MS-1",
    name: "Kita Sonnenschein",
    time: "09:30",
    children: 18,
    toddlers: 0,
    adults: 3,
    honoree: "",
    adultFlatRate: false,
    packageName: "Gruppenbesuch",
    tables: ["Hof"],
    kind: "group",
    status: "confirmed",
  };

  it("drops cancelled bookings and sorts by time", () => {
    const folder = buildTagesmappe({
      dateIso: "2026-11-11",
      source: "live",
      bookings: [
        { ...base, id: "late", name: "Spät", time: "11:00" },
        { ...base, id: "gone", name: "Weg", status: "cancelled" },
        { ...base, id: "early", name: "Früh", time: "09:00" },
      ],
    });
    expect(folderFootnote("live")).toContain("Buchungen dieses Tages");
    const plan = folder.pages.find((page) => page.kind === "tables" && page.title.includes("09:00"));
    if (plan?.kind !== "tables") throw new Error("tables");
    expect(plan.rows.map((row) => row.name)).toEqual(["Früh", "Spät"]);
    const sheets = folder.pages.filter((page) => page.kind === "party");
    expect(sheets.map((page) => page.kind === "party" && page.title)).toEqual([
      "Seite 3 – Früh",
      "Seite 4 – Spät",
    ]);
  });

  it("uses the weekend birthday window that contains the start", () => {
    const folder = buildTagesmappe({
      dateIso: "2026-11-14",
      source: "live",
      bookings: [{ ...base, kind: "birthday", packageName: "Geburtstag Deluxe", time: "15:00", children: 1, adults: 1, tables: [] }],
    });
    const sheet = folder.pages.find((page) => page.kind === "party");
    if (sheet?.kind !== "party") throw new Error("party");
    expect(sheet.window).toBe("15:00–19:00");
    expect(sheet.table).toBe("ohne Tisch");
    expect(sheet.packageName).toBe("Deluxe");
    expect(sheet.children).toBe(1);
    expect(sheet.adults).toBe(1);
    expect(sheet.coupons).toBe("1 Essenscoupon vorgesehen · Auswahl vor Ort");
  });

  it("keeps an empty day as one table-plan page", () => {
    const folder = buildTagesmappe({ dateIso: "2026-11-11", source: "live", bookings: [] });
    expect(folder.pages[0]?.kind).toBe("tables");
    if (folder.pages[0]?.kind === "tables") {
      expect(folder.pages[0].emptyLabel).toBe("In diesem Fenster ist kein Tisch belegt.");
    }
  });

  it("reads a booking view into a folder booking", () => {
    const booking = folderBookingFromView({
      id: "abc",
      reference: " MS-9 ",
      name: " Familie Keller ",
      time: "14:30",
      type: "Geburtstag",
      packageName: "Geburtstag Comfort",
      childrenCount: 8,
      toddlerCount: 1,
      adultCount: 4,
      honoreeFirstName: "Kim",
      adultFlatRate: true,
      tables: ["Tisch 3"],
      status: "confirmed",
    });
    expect(booking.kind).toBe("birthday");
    expect(booking.reference).toBe("MS-9");
    expect(booking.name).toBe("Familie Keller");
    expect(booking.adults).toBe(4);
    expect(booking.toddlers).toBe(1);
    expect(booking.honoree).toBe("Kim");
  });
});
