import { describe, expect, it } from "vitest";
import { newestLetters, plainText, replySubject, sentFolder, sortLetters } from "./letters";

describe("mailbox letters", () => {
  it("puts unread letters ahead of newer read ones", () => {
    const sorted = sortLetters([
      { seen: true, date: "2026-12-18T10:00:00.000Z", subject: "neu" },
      { seen: false, date: "2026-12-17T10:00:00.000Z", subject: "alt" },
      { seen: false, date: "2026-12-18T09:00:00.000Z", subject: "ungelesen" },
    ]);
    expect(sorted.map((letter) => letter.subject)).toEqual(["ungelesen", "alt", "neu"]);
  });

  it("keeps only the newest hundred after that order", () => {
    const letters = Array.from({ length: 101 }, (_, index) => ({
      seen: true,
      date: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    }));
    const page = newestLetters(letters);
    expect(page.truncated).toBe(true);
    expect(page.letters).toHaveLength(100);
    expect(page.letters[0]?.date > page.letters[99]!.date).toBe(true);
  });

  it("finds the sent folder and strips markup", () => {
    expect(sentFolder([
      { path: "INBOX", name: "Posteingang", special: "inbox" },
      { path: "Gesendet", name: "Gesendet", special: null },
    ])).toBe("Gesendet");
    expect(plainText("", "<p>Hallo<br>da</p>")).toBe("Hallo\nda");
    expect(replySubject("Termin")).toBe("Re: Termin");
    expect(replySubject("Re: Termin")).toBe("Re: Termin");
  });
});
