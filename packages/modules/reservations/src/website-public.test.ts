import { websiteWindowLabel } from "@masulino/contracts";
import { describe, expect, it } from "vitest";
import { monthSlotWindows } from "./website-public";

describe("month slots", () => {
  it("merges the two overlapping weekend mornings and keeps the afternoon", () => {
    const slots = monthSlotWindows("2026-12-12", "geburtstag");
    expect(slots).toEqual([
      { start: "10:00", end: "14:30" },
      { start: "15:30", end: "19:00" },
    ]);
    expect(slots.map(websiteWindowLabel)).toEqual(["10:00\u201314:30 Uhr", "15:30\u201319:00 Uhr"]);
  });

  it("keeps the single weekday birthday window", () => {
    expect(monthSlotWindows("2026-12-14", "geburtstag")).toEqual([{ start: "14:30", end: "19:00" }]);
  });

  it("keeps the single vacation window", () => {
    expect(monthSlotWindows("2026-12-23", "geburtstag")).toEqual([{ start: "12:00", end: "19:00" }]);
  });

  it("offers the Kita window on a weekday and none on Saturday", () => {
    expect(monthSlotWindows("2026-12-14", "kita")).toEqual([{ start: "09:00", end: "13:00" }]);
    expect(monthSlotWindows("2026-12-12", "kita")).toEqual([]);
  });
});
