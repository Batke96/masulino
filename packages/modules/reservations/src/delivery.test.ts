import { describe, expect, it } from "vitest";
import {
  formatGermanDate,
  formatReservationMail,
  handleOutboxJob,
  type ReservationMailPayload,
} from "./delivery";
import { readSmtpConfig } from "./smtp";

const sample: ReservationMailPayload = {
  kind: "confirmation",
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

describe("reservation mail", () => {
  it("formats guest dates as dd.mm.yyyy", () => {
    expect(formatGermanDate("2026-12-05")).toBe("05.12.2026");
    expect(formatGermanDate("bad")).toBe("bad");
  });

  it("formats a German confirmation", () => {
    const mail = formatReservationMail(sample);
    expect(mail.subject).toContain("MS-TEST1");
    expect(mail.text).toContain("Anna Beispiel");
    expect(mail.text).toContain("05.12.2026 um 14:30 Uhr");
    expect(mail.text).toContain("Paket: Deluxe");
    expect(mail.text).toContain("Storno-Test.");
  });

  it("formats reminder and cancellation subjects", () => {
    expect(formatReservationMail({ ...sample, kind: "reminder" }).subject).toMatch(/Erinnerung/);
    expect(formatReservationMail({ ...sample, kind: "cancellation" }).subject).toMatch(/Stornierung/);
  });

  it("formats a German rejection, with the reason when one was given", () => {
    const mail = formatReservationMail({
      ...sample,
      kind: "rejection",
      reference: "",
      reservationId: "",
      reason: "Kein Tisch frei.",
    });
    expect(mail.subject).toBe("Ihre Anfrage für den 05.12.2026");
    expect(mail.text).toContain("Hallo Anna Beispiel");
    expect(mail.text).toContain("05.12.2026 um 14:30 Uhr (Deluxe)");
    expect(mail.text).toContain("leider nicht annehmen");
    expect(mail.text).toContain("Grund: Kein Tisch frei.");
    expect(mail.text).not.toContain("Storno-Test.");
    const withoutReason = formatReservationMail({ ...sample, kind: "rejection", reference: "", reason: "  " });
    expect(withoutReason.text).not.toContain("Grund:");
  });

  it("ignores unrelated outbox job types", async () => {
    await expect(
      handleOutboxJob({
        id: "job",
        tenant_id: "tenant",
        job_type: "other.job",
        payload: sample,
        attempts: 1,
        max_attempts: 5,
      }),
    ).resolves.toBeUndefined();
  });

  it("requires SMTP env before sending", async () => {
    const host = process.env.SMTP_HOST;
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;
    const from = process.env.SMTP_FROM;
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    delete process.env.SMTP_FROM;
    expect(() => readSmtpConfig()).toThrow(/SMTP is not configured/);
    await expect(
      handleOutboxJob({
        id: "job",
        tenant_id: "tenant",
        job_type: "reservation.confirmation",
        payload: sample,
        attempts: 1,
        max_attempts: 5,
      }),
    ).rejects.toThrow(/SMTP is not configured/);
    if (host !== undefined) process.env.SMTP_HOST = host;
    if (user !== undefined) process.env.SMTP_USER = user;
    if (pass !== undefined) process.env.SMTP_PASS = pass;
    if (from !== undefined) process.env.SMTP_FROM = from;
  });
});
