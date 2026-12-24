import { describe, expect, it } from "vitest";
import { defaultMailRule, type ReservationMailPayload } from "@masulino/contracts";
import { payloadWithRule } from "./mail-rules";

const sample: ReservationMailPayload = {
  kind: "confirmation_deluxe",
  to: "gast@example.test",
  organizerName: "Anna Beispiel",
  reference: "MS-TEST1",
  localDate: "2026-12-05",
  localTime: "14:30",
  packageName: "Deluxe",
  cancellationPolicy: "Storno-Test.",
  reservationId: "11111111-1111-1111-1111-111111111111",
  version: 1,
};

describe("mail rule payload", () => {
  it("skips the job when the rule is off", () => {
    const rule = { ...defaultMailRule("confirmation_deluxe"), enabled: false };
    expect(payloadWithRule(rule, sample)).toBeNull();
  });

  it("copies the saved wording onto the job", () => {
    const rule = { ...defaultMailRule("confirmation_deluxe"), subject: "Betreff {Name}", text: "Text {Buchung}" };
    expect(payloadWithRule(rule, sample)).toMatchObject({
      templateSubject: "Betreff {Name}",
      templateText: "Text {Buchung}",
    });
  });

  it("leaves the built-in wording when no rule is stored yet", () => {
    expect(payloadWithRule(null, sample)).toEqual(sample);
  });

  it("keeps a new intake rule from sending while it is off", () => {
    const rule = { ...defaultMailRule("intake"), enabled: false };
    expect(payloadWithRule(rule, { ...sample, kind: "intake" })).toBeNull();
  });
});
