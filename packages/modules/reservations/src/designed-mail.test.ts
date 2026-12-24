import { describe, expect, it } from "vitest";
import { bookingMailExample } from "@masulino/contracts";
import { compileSmtpMail } from "./smtp";
import {
  previewPayload,
  renderAccountMail,
  renderPromoMail,
  renderSystemMail,
  birthdayMailExample,
} from "./designed-mail";

const config = {
  host: "smtp.example.test",
  port: 587,
  user: "info@example.test",
  pass: "secret",
  from: "info@example.test",
  fromName: "Masulino",
  secure: false,
};

describe("designed mail", () => {
  it("fills the confirmation html and embeds the ticket icon", () => {
    const mail = renderSystemMail(previewPayload("confirmation_deluxe"));
    expect(mail?.html).toContain("Anna Beispiel");
    expect(mail?.html).toContain("cid:mail-icons-masulino-icon-ticket-png@masulino");
    expect(mail?.html).toContain("cid:mail-logo-logo-comic-320-png@masulino");
    expect(mail?.html).toContain("Buchung ändern");
    expect(mail?.html).toContain("Kindermenü nach Wahl");
    expect(mail?.html).toContain("Mia, 7 Jahre");
    expect(mail?.html).not.toContain("icons/mail-96/");
    expect(mail?.html).not.toContain("logo/mail/");
    expect(mail?.html).not.toContain("{Buchung}");
    expect(mail?.html).not.toContain("Anfahrt");
    expect(mail?.html).not.toContain("Hausregeln");
    expect(mail?.html).not.toContain("geburtstagstisch-hero");
    expect(mail?.images.some((image) => image.contentType === "image/png")).toBe(true);
    expect(mail?.text).toContain("wir bestätigen Ihre Buchung");
  });

  it("drops the change button when the link is empty", () => {
    const mail = renderSystemMail({ ...bookingMailExample, kind: "confirmation_deluxe" });
    expect(mail?.html).not.toContain("Buchung ändern");
    expect(mail?.html).toContain("wir bestätigen Ihre Buchung");
  });

  it("shows only admission and chips on the Comfort Annahme", () => {
    const mail = renderSystemMail(previewPayload("confirmation_comfort"), "preview");
    expect(mail?.html).toContain("Eintritt");
    expect(mail?.html).toContain("Spielchips");
    expect(mail?.html).not.toContain("Kindermenü nach Wahl");
    expect(mail?.html).toContain("Geburtstag Comfort");
  });

  it("fills the Kita Annahme from the group table", () => {
    const mail = renderSystemMail(previewPayload("confirmation_kita"), "preview");
    expect(mail?.html).toContain("Kita Beispiel");
    expect(mail?.html).toContain("Brotdosen erlaubt");
    expect(mail?.html).toContain("09:00–13:00 Uhr");
    expect(mail?.html).not.toContain("karussell-hero");
  });

  it("drops the reason block when no reason is stored", () => {
    const mail = renderSystemMail({ ...bookingMailExample, kind: "rejection", reason: "" });
    expect(mail?.html).not.toContain("Kein Tisch frei.");
    expect(mail?.html).not.toContain(">Grund<");
  });

  it("keeps the reason row when a reason is stored", () => {
    const mail = renderSystemMail({ ...bookingMailExample, kind: "rejection", reason: "Kein Tisch frei." });
    expect(mail?.html).toContain("Kein Tisch frei.");
    expect(mail?.html).toContain(">Grund<");
  });

  it("keeps custom rules without an html frame", () => {
    expect(renderSystemMail({ ...bookingMailExample, kind: "custom" })).toBeNull();
  });

  it("shows only admission and chips for Comfort", () => {
    const mail = renderPromoMail("birthday", { ...birthdayMailExample, paket: "Comfort" }, "preview");
    expect(mail.html).toContain("Eintritt");
    expect(mail.html).toContain("Spielchips");
    expect(mail.html).not.toContain("Kindermenü nach Wahl");
    expect(mail.html).toContain("data:image/png;base64,");
  });

  it("renders the password mail as html", () => {
    const mail = renderAccountMail("passwort", { link: "https://example.test/reset" }, "preview");
    expect(mail.html).toContain("https://example.test/reset");
    expect(mail.html).toContain("data:image/png;base64,");
    expect(mail.html).not.toContain("logo/mail/");
    expect(mail.text).toContain("30 Minuten");
  });

  it("renders the invitation mail as html", () => {
    const mail = renderAccountMail("einladung", { name: "Anna Beispiel", link: "https://example.test/invite" }, "preview");
    expect(mail.html).toContain("Anna Beispiel");
    expect(mail.html).toContain("https://example.test/invite");
    expect(mail.html).toContain("data:image/png;base64,");
    expect(mail.text).toContain("7 Tage");
  });

  it("compiles html and the plain text together", async () => {
    const mail = renderSystemMail(previewPayload("confirmation_deluxe"));
    const raw = await compileSmtpMail(
      {
        to: "gast@example.test",
        subject: mail?.subject ?? "",
        text: mail?.text ?? "",
        html: mail?.html,
        attachments: mail?.images,
      },
      config,
    );
    const source = raw.toString("utf8");
    expect(source).toContain("multipart/");
    expect(source).toContain("Content-Type: text/plain");
    expect(source).toContain("Content-Type: text/html");
    expect(source).toContain("Content-ID:");
  });
});
