import { describe, expect, it } from "vitest";
import {
  isReservationSubject,
  nextSequenceBefore,
  plainText,
  prepareLetterHtml,
  replySubject,
  assertNewFolderName,
  presentFolder,
  sentFolder,
  folderMessageCount,
  isTrashPath,
  sequenceWindow,
  showRemoteImages,
  sortFolders,
  sortLetters,
  textParts,
} from "./letters";

describe("mailbox letters", () => {
  it("orders letters by date, newest first", () => {
    const sorted = sortLetters([
      { uid: 1, seen: true, date: "2026-12-18T10:00:00.000Z", subject: "neu" },
      { uid: 2, seen: false, date: "2026-12-17T10:00:00.000Z", subject: "alt" },
      { uid: 3, seen: false, date: "2026-12-18T09:00:00.000Z", subject: "früher" },
    ]);
    expect(sorted.map((letter) => letter.subject)).toEqual(["neu", "früher", "alt"]);
  });

  it("pages forty sequence numbers and stops at the start", () => {
    expect(sequenceWindow(0, null)).toBeNull();
    expect(sequenceWindow(25, null)).toEqual({ start: 1, end: 25 });
    expect(nextSequenceBefore(sequenceWindow(25, null))).toBeNull();
    expect(sequenceWindow(100, null)).toEqual({ start: 61, end: 100 });
    expect(sequenceWindow(100, 60)).toEqual({ start: 21, end: 60 });
    expect(sequenceWindow(100, 20)).toEqual({ start: 1, end: 20 });
    expect(nextSequenceBefore(sequenceWindow(100, 20))).toBeNull();
  });

  it("uses mailbox exists when STATUS disagrees", () => {
    expect(folderMessageCount(14, 14)).toBe(14);
    expect(folderMessageCount(14, 40)).toBe(40);
    expect(folderMessageCount(undefined, 8)).toBe(8);
    expect(folderMessageCount(3, undefined)).toBe(3);
  });

  it("treats the trash folder and its nested paths as trash", () => {
    const folders = [
      { path: "INBOX", name: "Posteingang", special: "inbox" as const },
      { path: "Papierkorb", name: "Papierkorb", special: "trash" as const },
    ];
    expect(isTrashPath("Papierkorb", folders)).toBe(true);
    expect(isTrashPath("Papierkorb/Personal", folders)).toBe(true);
    expect(isTrashPath("INBOX", folders)).toBe(false);
  });

  it("recognises reservation subjects", () => {
    expect(isReservationSubject("Bestätigung Ihrer Buchung")).toBe(true);
    expect(isReservationSubject("Reservierung Samstag")).toBe(true);
    expect(isReservationSubject("Ihre Anfrage für den 18.12.")).toBe(true);
    expect(isReservationSubject("Stornierung Ihrer Buchung")).toBe(true);
    expect(isReservationSubject("Versendet: Olivenöl")).toBe(false);
  });

  it("turns web addresses into links and leaves the trailing period", () => {
    expect(textParts("Siehe https://example.test/paket.")).toEqual([
      { kind: "text", value: "Siehe " },
      { kind: "link", value: "https://example.test/paket" },
      { kind: "text", value: "." },
    ]);
  });

  it("keeps letter markup, parks remote images, and inlines cid pictures", () => {
    const prepared = prepareLetterHtml(
      '<p>Hallo</p><script>alert(1)</script><img src="cid:logo@mail" alt="Logo"><img src="https://example.test/pixel.gif" alt="">',
      new Map([["logo@mail", "data:image/gif;base64,R0lGODlh"]]),
    );
    expect(prepared?.html).toContain("Hallo");
    expect(prepared?.html).not.toContain("script");
    expect(prepared?.html).toContain("data:image/gif;base64,R0lGODlh");
    expect(prepared?.html).toContain('data-src="https://example.test/pixel.gif"');
    expect(prepared?.html).not.toMatch(/\ssrc="https:\/\/example\.test\/pixel\.gif"/);
    expect(prepared?.hasRemoteImages).toBe(true);
    expect(showRemoteImages(prepared?.html ?? "")).toContain('src="https://example.test/pixel.gif"');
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

  it("labels system folders in German and sorts custom folders after them", () => {
    expect(presentFolder({ path: "INBOX", name: "INBOX", special: "inbox" }).name).toBe("Posteingang");
    expect(presentFolder({ path: "Junk", name: "Junk", special: null }).name).toBe("Spam");
    expect(sortFolders([
      { path: "Vermieter", name: "Vermieter", special: null },
      { path: "INBOX", name: "INBOX", special: "inbox" },
      { path: "Personal", name: "Personal", special: null },
      { path: "Gesendet", name: "Gesendet", special: null },
    ]).map((folder) => folder.name)).toEqual(["Posteingang", "Gesendet", "Personal", "Vermieter"]);
  });

  it("keeps one Papierkorb and shows nested or extra trash folders by their own name", () => {
    expect(presentFolder({ path: "Papierkorb/Ready2Order", name: "Ready2Order", special: null })).toEqual({
      path: "Papierkorb/Ready2Order",
      name: "Ready2Order",
      special: null,
    });
    expect(presentFolder({ path: "Papierkorb.Ready2Order", name: "Ready2Order", special: null }).name).toBe("Ready2Order");
    expect(sortFolders([
      { path: "INBOX", name: "INBOX", special: "inbox" },
      { path: "Papierkorb", name: "Papierkorb", special: null },
      { path: "Trash", name: "Trash", special: null },
      { path: "Papierkorb/Ready2Order", name: "Ready2Order", special: null },
      { path: "Papierkorb/Alt", name: "Alt", special: null },
    ]).map((folder) => [folder.name, folder.special])).toEqual([
      ["Posteingang", "inbox"],
      ["Papierkorb", "trash"],
      ["Alt", null],
      ["Ready2Order", null],
      ["Trash", null],
    ]);
  });

  it("rejects empty, reserved, and duplicate folder names", () => {
    const existing = [{ path: "Personal", name: "Personal", special: null }];
    expect(() => assertNewFolderName("  ", existing)).toThrow(/passt nicht/);
    expect(() => assertNewFolderName("Posteingang", existing)).toThrow(/besteht schon/);
    expect(() => assertNewFolderName("Personal", existing)).toThrow(/besteht schon/);
    expect(assertNewFolderName("Buchhaltung", existing)).toBe("Buchhaltung");
  });
});
