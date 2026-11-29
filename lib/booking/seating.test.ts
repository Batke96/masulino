import { describe, expect, it } from "vitest";
import { floorModules, tableSeats } from "./tables";
import { isSeatingFrozen, planSeating, seatingFreeze, type SeatModule, type SeatParty } from "./seating";

const day = "2026-12-01";
const zone = "Europe/Berlin";
const open = "2026-11-30T13:29:00.000Z";
const shut = "2026-11-30T13:30:00.000Z";

function party(id: string, children: number, modules: SeatModule[] = [], revise = false): SeatParty {
  return {
    id,
    children,
    start: "2026-12-01T14:00:00.000Z",
    end: "2026-12-01T16:00:00.000Z",
    modules,
    revise,
  };
}

function modulesOf(plan: ReturnType<typeof planSeating>, id: string): SeatModule[] {
  return plan.assignments.find((row) => row.id === id)?.modules ?? [];
}

describe("floor inventory", () => {
  it("counts 14 groups and 188 seats, with the column taken off T7 and T14", () => {
    expect(tableSeats).toHaveLength(14);
    expect(tableSeats.reduce((sum, seat) => sum + seat.seats, 0)).toBe(188);
    expect(floorModules().reduce((sum, module) => sum + module.seats, 0)).toBe(188);
    expect(tableSeats.find((seat) => seat.id === 1)?.modules[0]?.seats).toBe(10);
    expect(tableSeats.find((seat) => seat.id === 7)?.modules.map((module) => module.seats)).toEqual([9, 6]);
    expect(tableSeats.find((seat) => seat.id === 14)?.modules.map((module) => module.seats)).toEqual([9, 6]);
  });
});

describe("seating freeze", () => {
  it("closes at 14:30 on the day before, Europe/Berlin", () => {
    expect(seatingFreeze(day, zone).toISOString()).toBe(shut);
    expect(isSeatingFrozen(day, zone, new Date(open))).toBe(false);
    expect(isSeatingFrozen(day, zone, new Date(shut))).toBe(true);
  });
});

describe("plan seating", () => {
  it("keeps a party inside neighbouring groups", () => {
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: open,
      parties: [party("a", 20)],
    });
    expect(plan.unplaced).toEqual([]);
    expect(modulesOf(plan, "a").map((module) => module.table)).toEqual([8, 8, 7]);
    expect(plan.suggestions).toEqual([]);
  });

  it("uses one group before it joins a second", () => {
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: open,
      parties: [party("a", 6)],
    });
    expect(modulesOf(plan, "a")).toHaveLength(1);
  });

  it("puts twelve children on two adjacent modules of T4 when T2 is taken", () => {
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: shut,
      parties: [party("hold", 12, [{ table: 2, module: 1 }, { table: 2, module: 2 }]), party("a", 12)],
    });
    expect(modulesOf(plan, "a")).toEqual([
      { table: 4, module: 1 },
      { table: 4, module: 2 },
    ]);
  });

  it("packs a shared edge instead of leaving a gap inside the party", () => {
    const hold = [4, 5, 6].flatMap((table) => [1, 2, 3].map((module) => ({ table, module })));
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: shut,
      parties: [party("hold", 18, hold), party("a", 16)],
    });
    expect(modulesOf(plan, "a")).toEqual([
      { table: 1, module: 1 },
      { table: 2, module: 1 },
    ]);
  });

  it("leaves the larger row free when the upper row can hold the parties", () => {
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: open,
      parties: [party("a", 6), party("b", 6)],
    });
    const tables = [...modulesOf(plan, "a"), ...modulesOf(plan, "b")].map((module) => module.table);
    expect(tables.every((table) => table <= 6)).toBe(true);
  });

  it("moves a flexible party when a later booking shares the day", () => {
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: open,
      parties: [party("a", 9, [{ table: 14, module: 1 }]), party("b", 9)],
    });
    expect(modulesOf(plan, "a")).toEqual([{ table: 7, module: 1 }]);
    expect(modulesOf(plan, "b")).toEqual([{ table: 14, module: 1 }]);
  });

  it("keeps a frozen assignment where it is", () => {
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: shut,
      parties: [party("a", 9, [{ table: 14, module: 1 }]), party("b", 9)],
    });
    expect(modulesOf(plan, "a")).toEqual([{ table: 14, module: 1 }]);
    expect(modulesOf(plan, "b")).toEqual([{ table: 7, module: 1 }]);
  });

  it("refuses a frozen guest-count change that does not fit the same group", () => {
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: shut,
      parties: [party("a", 11, [{ table: 1, module: 1 }], true)],
    });
    expect(plan.unplaced).toEqual(["a"]);
    expect(plan.suggestions).toEqual([]);
  });

  it("suggests the right-hand corner without seating across it", () => {
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: open,
      parties: [party("a", 103)],
    });
    expect(plan.unplaced).toEqual(["a"]);
    expect(plan.assignments.find((row) => row.id === "a")).toBeUndefined();
    expect(plan.suggestions).toEqual(["T6–T7"]);
  });

  it("suggests T6–T7 when only that corner joins the free modules", () => {
    const free = new Set(["06.3", "07.2"]);
    const held: SeatModule[] = floorModules()
      .filter((module) => !free.has(`${String(module.table).padStart(2, "0")}.${module.module}`))
      .map((module) => ({ table: module.table, module: module.module }));
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: shut,
      parties: [party("hold", 6, held), party("a", 12)],
    });
    expect(plan.unplaced).toContain("a");
    expect(modulesOf(plan, "a")).toEqual([]);
    expect(plan.suggestions).toEqual(["T6–T7"]);
  });

  it("seats 86 children on the whole upper row", () => {
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: open,
      parties: [party("a", 86)],
    });
    const modules = modulesOf(plan, "a");
    expect(plan.unplaced).toEqual([]);
    expect(new Set(modules.map((module) => module.table))).toEqual(new Set([1, 2, 3, 4, 5, 6]));
    expect(modules).toHaveLength(13);
    expect(plan.suggestions).toEqual([]);
  });
});
