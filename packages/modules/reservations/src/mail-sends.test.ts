import { describe, expect, it } from "vitest";
import type { ReservationMailPayload } from "@masulino/contracts";
import { mailSendLabel, reconstructMailSend, requestIdFromIdempotencyKey } from "./mail-sends";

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
  templateSubject: "Hallo {Name}",
  templateText: "Buchung {Buchung} am {Termin}.",
};

describe("mail send proof", () => {
  it("reads the request id from rejection and intake keys", () => {
    expect(requestIdFromIdempotencyKey("website_request.rejection:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")).toBe(
      "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    );
    expect(
      requestIdFromIdempotencyKey("website_request.received:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb:intake"),
    ).toBe("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb");
    expect(
      requestIdFromIdempotencyKey("website_request.rejection:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa:custom"),
    ).toBe("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa");
    expect(requestIdFromIdempotencyKey("reservation.confirmation:11111111-1111-1111-1111-111111111111:v1")).toBeNull();
  });

  it("labels the system kinds", () => {
    expect(mailSendLabel("confirmation_deluxe")).toBe("Annahme Deluxe");
    expect(mailSendLabel("reminder")).toBe("Erinnerung");
    expect(mailSendLabel("rejection")).toBe("Ablehnung");
  });

  it("rebuilds subject, text and html from the stored payload", () => {
    const mail = reconstructMailSend(sample);
    expect(mail.subject).toBe("Hallo Anna Beispiel");
    expect(mail.text).toBe("Buchung MS-TEST1 am 05.12.2026 um 14:30 Uhr.");
    expect(mail.html).toContain("Anna Beispiel");
  });
});
