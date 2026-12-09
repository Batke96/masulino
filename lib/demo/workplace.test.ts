import { describe, expect, it } from "vitest";
import { fixturePackage, homeTableSeat, shiftClock, workplaceFixtures } from "./workplace";

describe("workplace fixtures", () => {
  it("keeps the sample visit shape", () => {
    expect(workplaceFixtures.map((row) => row.name)).toEqual(["Familie Beispiel", "Familie Anfrage"]);
    expect(homeTableSeat().id).toBe(1);
    expect(fixturePackage.priceMinor).toBe(25000);
    expect(shiftClock("14:00", -30)).toBe("13:30");
    expect(shiftClock("16:00", 30)).toBe("16:30");
  });
});
