import { describe, expect, it } from "vitest";
import {
  bookingMailExample,
  confirmationRuleKey,
  defaultMailRule,
  defaultMailRules,
  fillMailTemplate,
  placeholdersForEvent,
} from "./mail";

describe("automatic mail placeholders", () => {
  it("lists booking tokens including the reservation reference", () => {
    expect(placeholdersForEvent("reservation.confirmed")).toEqual([
      "{Name}",
      "{Paket}",
      "{Termin}",
      "{Datum}",
      "{Grund}",
      "{Buchung}",
      "{Link}",
    ]);
    expect(placeholdersForEvent("website_application.received")).toEqual(["{Name}", "{Stelle}"]);
  });

  it("fills booking and application tokens", () => {
    const booking = fillMailTemplate(
      { subject: "Buchung {Buchung}", text: "Hallo {Name}, {Paket} am {Termin}." },
      bookingMailExample,
    );
    expect(booking.subject).toBe("Buchung MS-BEISPIEL");
    expect(booking.text).toContain("Anna Beispiel");
    expect(booking.text).toContain("09.12.2026 um 14:30 Uhr");
    const application = fillMailTemplate(
      { subject: "Bewerbung", text: "Hallo {Name}, Stelle {Stelle}." },
      { ...bookingMailExample, kind: "application" },
    );
    expect(application.text).toBe("Hallo Anna Beispiel, Stelle Service, Kasse & Spielbereich.");
  });

  it("starts the new system rules switched off", () => {
    const rules = defaultMailRules();
    expect(rules.map((rule) => rule.key)).toEqual([
      "confirmation_comfort",
      "confirmation_deluxe",
      "confirmation_kita",
      "reminder",
      "rejection",
      "cancellation",
      "intake",
      "reschedule",
      "application",
    ]);
    expect(defaultMailRule("confirmation_deluxe").enabled).toBe(true);
    expect(defaultMailRule("confirmation_comfort").enabled).toBe(true);
    expect(defaultMailRule("confirmation_kita").enabled).toBe(true);
    expect(defaultMailRule("intake").enabled).toBe(false);
    expect(defaultMailRule("reschedule").enabled).toBe(false);
    expect(defaultMailRule("application").enabled).toBe(false);
    expect(defaultMailRule("intake").event).toBe("website_request.received");
  });

  it("picks the Annahme that belongs to the booked package", () => {
    expect(confirmationRuleKey("Geburtstag Comfort")).toBe("confirmation_comfort");
    expect(confirmationRuleKey("Geburtstag Deluxe")).toBe("confirmation_deluxe");
    expect(confirmationRuleKey("Kita- und Schulbesuch")).toBe("confirmation_kita");
  });
});
