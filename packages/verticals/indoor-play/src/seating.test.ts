import type { SeatModule, SeatParty } from "@masulino/contracts";
import { describe, expect, it } from "vitest";
import { floorModules, floorTables, seatFill } from "./floor";
import { isSeatingFrozen, planSeating, seatingFreeze } from "./seating";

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
    expect(floorTables).toHaveLength(14);
    expect(floorTables.reduce((sum, seat) => sum + seat.seats, 0)).toBe(188);
    expect(floorModules()).toHaveLength(14);
    expect(seatFill([1], 10)).toEqual({ seats: 10, ratio: 1 });
    expect(seatFill([8, 9, 10], 28)).toEqual({ seats: 36, ratio: 28 / 36 });
    expect(seatFill([], 10)).toEqual({ seats: 0, ratio: null });
    expect(floorModules().reduce((sum, table) => sum + table.seats, 0)).toBe(188);
    expect(floorModules().map((table) => table.name)).toEqual(floorTables.map((seat) => `Tisch ${seat.id}`));
    expect(floorTables.find((seat) => seat.id === 1)?.seats).toBe(10);
    expect(floorTables.find((seat) => seat.id === 7)?.seats).toBe(15);
    expect(floorTables.find((seat) => seat.id === 14)?.seats).toBe(15);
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
  it("seats 20 people on T1 and T2", () => {
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: open,
      parties: [party("a", 20)],
    });
    expect(plan.unplaced).toEqual([]);
    expect(modulesOf(plan, "a")).toEqual([
      { table: 1, module: 1 },
      { table: 2, module: 1 },
    ]);
    expect(plan.suggestions).toEqual([]);
  });

  it("uses the smallest fitting table before it joins a second", () => {
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: open,
      parties: [party("a", 6)],
    });
    expect(modulesOf(plan, "a")).toEqual([{ table: 1, module: 1 }]);
  });

  it("puts twelve people on the next exact table when T2 is taken", () => {
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: shut,
      parties: [party("hold", 12, [{ table: 2, module: 1 }]), party("a", 12)],
    });
    expect(modulesOf(plan, "a")).toEqual([{ table: 8, module: 1 }]);
  });

  it("keeps a party on neighbouring tables", () => {
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: shut,
      parties: [party("hold", 18, [{ table: 4, module: 1 }, { table: 5, module: 1 }, { table: 6, module: 1 }]), party("a", 16)],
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
    expect(modulesOf(plan, "a")).toEqual([{ table: 1, module: 1 }]);
    expect(modulesOf(plan, "b")).toEqual([{ table: 3, module: 1 }]);
  });

  it("keeps a frozen assignment where it is", () => {
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: shut,
      parties: [party("a", 9, [{ table: 14, module: 1 }]), party("b", 9)],
    });
    expect(modulesOf(plan, "a")).toEqual([{ table: 14, module: 1 }]);
    expect(modulesOf(plan, "b")).toEqual([{ table: 1, module: 1 }]);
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

  it("suggests T6–T7 when only that corner joins the free tables", () => {
    const held: SeatModule[] = floorTables
      .filter((seat) => seat.id !== 6 && seat.id !== 7)
      .map((seat) => ({ table: seat.id, module: 1 }));
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: shut,
      parties: [party("hold", 6, held), party("a", 30)],
    });
    expect(plan.unplaced).toContain("a");
    expect(modulesOf(plan, "a")).toEqual([]);
    expect(plan.suggestions).toEqual(["T6–T7"]);
  });

  it("seats 30 people on the whole of T4 and T5", () => {
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: open,
      parties: [party("a", 30)],
    });
    expect(plan.unplaced).toEqual([]);
    expect(modulesOf(plan, "a")).toEqual([
      { table: 4, module: 1 },
      { table: 5, module: 1 },
    ]);
    expect(plan.suggestions).toEqual([]);
  });

  it("keeps an afternoon party off a table the morning already uses", () => {
    const saturday = "2026-12-05";
    const plan = planSeating({
      serviceDate: saturday,
      timeZone: zone,
      now: "2026-12-04T13:30:00.000Z",
      parties: [
        {
          id: "morning",
          children: 10,
          start: "2026-12-05T09:00:00.000Z",
          end: "2026-12-05T13:00:00.000Z",
          modules: [{ table: 1, module: 1 }],
          revise: false,
        },
        {
          id: "afternoon",
          children: 10,
          start: "2026-12-05T14:00:00.000Z",
          end: "2026-12-05T18:00:00.000Z",
          modules: [],
          revise: false,
        },
      ],
    });
    expect(modulesOf(plan, "morning")).toEqual([{ table: 1, module: 1 }]);
    expect(modulesOf(plan, "afternoon")).toEqual([{ table: 3, module: 1 }]);
  });

  it("still books the afternoon on the morning table when no other table fits", () => {
    const saturday = "2026-12-05";
    const held: SeatModule[] = floorTables
      .filter((seat) => seat.id !== 1)
      .map((seat) => ({ table: seat.id, module: 1 }));
    const plan = planSeating({
      serviceDate: saturday,
      timeZone: zone,
      now: "2026-12-04T13:30:00.000Z",
      parties: [
        {
          id: "morning",
          children: 10,
          start: "2026-12-05T09:00:00.000Z",
          end: "2026-12-05T13:00:00.000Z",
          modules: [{ table: 1, module: 1 }],
          revise: false,
        },
        {
          id: "held",
          children: 6,
          start: "2026-12-05T14:00:00.000Z",
          end: "2026-12-05T18:00:00.000Z",
          modules: held,
          revise: false,
        },
        {
          id: "afternoon",
          children: 10,
          start: "2026-12-05T14:00:00.000Z",
          end: "2026-12-05T18:00:00.000Z",
          modules: [],
          revise: false,
        },
      ],
    });
    expect(plan.unplaced).toEqual([]);
    expect(modulesOf(plan, "afternoon")).toEqual([{ table: 1, module: 1 }]);
  });

  it("keeps packing a weekday onto the same table in both windows", () => {
    const plan = planSeating({
      serviceDate: day,
      timeZone: zone,
      now: open,
      parties: [
        {
          id: "early",
          children: 10,
          start: "2026-12-01T09:00:00.000Z",
          end: "2026-12-01T13:00:00.000Z",
          modules: [],
          revise: false,
        },
        {
          id: "late",
          children: 10,
          start: "2026-12-01T14:00:00.000Z",
          end: "2026-12-01T18:00:00.000Z",
          modules: [],
          revise: false,
        },
      ],
    });
    expect(modulesOf(plan, "early")).toEqual([{ table: 1, module: 1 }]);
    expect(modulesOf(plan, "late")).toEqual([{ table: 1, module: 1 }]);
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
    expect(modules).toHaveLength(6);
    expect(plan.suggestions).toEqual([]);
  });
});
