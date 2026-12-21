import { describe, expect, it } from "vitest";
import { mergeAppOrder, moveAppByOffset, moveAppId, moveAppToIndex, parseAppOrder, readAppOrder, writeAppOrder } from "./app-order";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    getItem(key: string) {
      return data[key] ?? null;
    },
    setItem(key: string, value: string) {
      data[key] = value;
    },
    data,
  };
}

describe("sidebar app order", () => {
  it("keeps a saved order and appends newly visible apps", () => {
    expect(mergeAppOrder(["reports", "bookings", "gone"], ["bookings", "team", "reports"])).toEqual([
      "reports",
      "bookings",
      "team",
    ]);
  });

  it("moves one app onto another slot", () => {
    expect(moveAppId(["bookings", "team", "reports"], "reports", "bookings")).toEqual([
      "reports",
      "bookings",
      "team",
    ]);
    expect(moveAppByOffset(["bookings", "team", "reports"], "team", -1)).toEqual([
      "team",
      "bookings",
      "reports",
    ]);
    expect(moveAppByOffset(["bookings", "team", "reports"], "bookings", -1)).toEqual([
      "bookings",
      "team",
      "reports",
    ]);
    expect(moveAppToIndex(["bookings", "team", "reports"], 2, 0)).toEqual([
      "reports",
      "bookings",
      "team",
    ]);
  });

  it("reads a stored order for the signed-in account", () => {
    const storage = memoryStorage();
    writeAppOrder("user@example.test", ["team", "bookings"], storage);
    expect(readAppOrder("user@example.test", ["bookings", "team", "reports"], storage)).toEqual([
      "team",
      "bookings",
      "reports",
    ]);
    expect(parseAppOrder("{")).toEqual([]);
    expect(readAppOrder("other@example.test", ["bookings", "team"], storage)).toEqual(["bookings", "team"]);
  });
});
