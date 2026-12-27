import { beforeEach, describe, expect, it } from "vitest";
import { useLocalMailbox } from "./config";
import {
  createLocalFolder,
  listLocalFolders,
  listLocalLetters,
  moveLocalLetter,
  resetLocalMailbox,
} from "./local";

describe("local mailbox", () => {
  beforeEach(() => {
    resetLocalMailbox();
  });

  it("stays off in production and on a local workspace without credentials", () => {
    expect(useLocalMailbox({ NODE_ENV: "production" })).toBe(false);
    expect(useLocalMailbox({ NODE_ENV: "production", SMTP_USER: "info@example.test", SMTP_PASS: "secret" })).toBe(false);
    expect(useLocalMailbox({ NODE_ENV: "development" })).toBe(true);
    expect(useLocalMailbox({ NODE_ENV: "development", SMTP_USER: "info@example.test", SMTP_PASS: "secret" })).toBe(false);
  });

  it("lists dummy letters and moves one into a later folder", async () => {
    const folders = await listLocalFolders();
    expect(folders.map((folder) => folder.name)).toEqual([
      "Posteingang",
      "Gesendet",
      "Entwürfe",
      "Papierkorb",
      "Spam",
      "1. aktuelle Rechnungen",
      "1. Kundenanfragen",
      "1.1 Geburtstagsreservierungen",
      "1.1.1 müssen noch",
      "1.1.2 bestätigt",
      "1.1.3 Schulen & Kitas",
      "1.1.4 Warteliste",
      "1.2 Anfragen",
      "1.2.1 Spenden & Sponsoring",
      "2. Lieferanten",
      "3. Personal",
      "4. Behörden",
      "5. Archiv",
    ]);
    const inbox = await listLocalLetters("INBOX");
    expect(inbox.total).toBe(3);
    expect(inbox.unseen).toBe(2);
    expect(inbox.letters.map((letter) => letter.subject)).toEqual([
      "Geburtstagsreservierung Samstag",
      "Frage zu freien Terminen",
      "Kita-Anfrage Januar",
    ]);
    await moveLocalLetter("INBOX", 3, "1.2.1 Spenden & Sponsoring");
    expect((await listLocalLetters("INBOX")).total).toBe(2);
    expect((await listLocalLetters("1.2.1 Spenden & Sponsoring")).letters.map((letter) => letter.uid)).toEqual([3]);
  });

  it("adds a custom folder without touching the dummy letters", async () => {
    await createLocalFolder("Buchhaltung");
    const folders = await listLocalFolders();
    expect(folders.some((folder) => folder.name === "Buchhaltung")).toBe(true);
    expect((await listLocalLetters("INBOX")).total).toBe(3);
  });
});