import { describe, expect, it } from "vitest";
import { defaultRosterRules, remapRosterIds, type RosterState } from "./roster";

describe("roster defaults", () => {
  it("includes a Ferien rule beside the holiday rule", () => {
    const rules = defaultRosterRules();
    expect(rules.days.ferien).toMatchObject({ min: 3, max: 5, leadRole: "schichtleiter" });
    expect(rules.days.feiertag).toMatchObject({ min: 3, max: 5 });
  });

  it("turns fixture ids into uuids before a write", () => {
    const state: RosterState = {
      employees: [{
        id: "emp-1",
        name: "Nova",
        email: "",
        role: "mitarbeiter",
        targetHours: 0,
        maxHours: 40,
        priority: "standard",
        skills: { kasse: false, reinigung: false, oeffnung: false, stosszeit: false },
        principalId: null,
        invited: false,
      }],
      availability: {},
      exceptions: [],
      rules: defaultRosterRules(),
      plans: {},
      punches: [],
      corrections: [],
    };
    const remapped = remapRosterIds(state);
    expect(remapped.employees[0]?.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(remapped.availability[remapped.employees[0]!.id]).toBeTruthy();
  });
});
