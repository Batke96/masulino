import {
  assertAddress,
  assertFolder,
  assertNewFolderName,
  isTrashPath,
  nextSequenceBefore,
  replySubject,
  sentFolder,
  sequenceWindow,
  sortFolders,
  sortLetters,
  type MailAttachment,
  type MailFolder,
  type MailSummary,
} from "./letters";
type LocalLetter = {
  uid: number;
  from: string;
  to: string;
  subject: string;
  date: string;
  text: string;
  html: string | null;
  hasRemoteImages: boolean;
  messageId: string;
  references: string[];
  attachments: MailAttachment[];
  seen: boolean;
  hasAttachment: boolean;
};

const missing = "Das Postfach ist gerade nicht erreichbar.";

const seedFolders: MailFolder[] = [
  { path: "INBOX", name: "INBOX", special: "inbox" },
  { path: "Gesendet", name: "Gesendet", special: "sent" },
  { path: "Entwürfe", name: "Entwürfe", special: "drafts" },
  { path: "Papierkorb", name: "Papierkorb", special: "trash" },
  { path: "Spam", name: "Spam", special: "junk" },
  { path: "1. aktuelle Rechnungen", name: "1. aktuelle Rechnungen", special: null },
  { path: "1. Kundenanfragen", name: "1. Kundenanfragen", special: null },
  { path: "1.1 Geburtstagsreservierungen", name: "1.1 Geburtstagsreservierungen", special: null },
  { path: "1.1.1 müssen noch", name: "1.1.1 müssen noch", special: null },
  { path: "1.1.2 bestätigt", name: "1.1.2 bestätigt", special: null },
  { path: "1.1.3 Schulen & Kitas", name: "1.1.3 Schulen & Kitas", special: null },
  { path: "1.1.4 Warteliste", name: "1.1.4 Warteliste", special: null },
  { path: "1.2 Anfragen", name: "1.2 Anfragen", special: null },
  { path: "1.2.1 Spenden & Sponsoring", name: "1.2.1 Spenden & Sponsoring", special: null },
  { path: "2. Lieferanten", name: "2. Lieferanten", special: null },
  { path: "3. Personal", name: "3. Personal", special: null },
  { path: "4. Behörden", name: "4. Behörden", special: null },
  { path: "5. Archiv", name: "5. Archiv", special: null },
];

function letter(partial: Omit<LocalLetter, "html" | "hasRemoteImages" | "messageId" | "references" | "attachments" | "hasAttachment" | "to"> & Partial<LocalLetter>): LocalLetter {
  return {
    to: "Masulino <info@masulino.de>",
    html: null,
    hasRemoteImages: false,
    messageId: `<dummy-${partial.uid}@example.test>`,
    references: [],
    attachments: [],
    hasAttachment: false,
    ...partial,
  };
}

function seedLetters(): Map<string, LocalLetter[]> {
  const boxes = new Map<string, LocalLetter[]>();
  for (const folder of seedFolders) boxes.set(folder.path, []);
  boxes.set("INBOX", [
    letter({
      uid: 3,
      from: "Kim Beispiel <kim@example.test>",
      subject: "Geburtstagsreservierung Samstag",
      date: "2026-12-25T18:34:00.000Z",
      seen: false,
      text: "Guten Tag,\nwir möchten Samstagvormittag feiern.\nViele Grüße\nKim Beispiel",
    }),
    letter({
      uid: 2,
      from: "Alex Muster <alex@example.test>",
      subject: "Frage zu freien Terminen",
      date: "2026-12-13T14:59:00.000Z",
      seen: true,
      text: "Hallo,\nsind am Wochenende noch Tische frei?\nAlex",
    }),
    letter({
      uid: 1,
      from: "Riley Probe <riley@example.test>",
      subject: "Kita-Anfrage Januar",
      date: "2026-12-12T08:21:00.000Z",
      seen: false,
      text: "Guten Tag,\nwir planen einen Kita-Besuch im Januar.\nRiley Probe",
    }),
  ]);
  return boxes;
}

let folders = seedFolders.map((folder) => ({ ...folder }));
let boxes = seedLetters();
let nextUid = 4;

function box(path: string): LocalLetter[] {
  const folder = assertFolder(path);
  const letters = boxes.get(folder);
  if (!letters) throw new Error("Der Ordner passt nicht.");
  return letters;
}

function summary(item: LocalLetter): MailSummary {
  return {
    uid: item.uid,
    from: item.from,
    subject: item.subject,
    date: item.date,
    seen: item.seen,
    hasAttachment: item.hasAttachment,
  };
}

function findLetter(path: string, uid: number): LocalLetter {
  const found = box(path).find((item) => item.uid === uid);
  if (!found) throw new Error(missing);
  return found;
}

export function resetLocalMailbox(): void {
  folders = seedFolders.map((folder) => ({ ...folder }));
  boxes = seedLetters();
  nextUid = 4;
}

export async function listLocalFolders(): Promise<MailFolder[]> {
  return sortFolders(folders);
}

export async function createLocalFolder(nameValue: string): Promise<MailFolder[]> {
  const name = assertNewFolderName(nameValue, sortFolders(folders));
  folders = [...folders, { path: name, name, special: null }];
  boxes.set(name, []);
  return sortFolders(folders);
}

export async function listLocalLetters(
  folderPath: string,
  before: number | null = null,
): Promise<{ letters: MailSummary[]; nextBefore: number | null; total: number; unseen: number }> {
  const rows = sortLetters(box(folderPath));
  const oldestFirst = [...rows].reverse();
  const total = oldestFirst.length;
  const unseen = rows.filter((item) => !item.seen).length;
  const window = sequenceWindow(total, before);
  if (!window) return { letters: [], nextBefore: null, total, unseen };
  const page = oldestFirst.slice(window.start - 1, window.end).map(summary);
  return { letters: sortLetters(page), nextBefore: nextSequenceBefore(window), total, unseen };
}

export async function readLocalLetter(folderPath: string, uid: number): Promise<Omit<LocalLetter, "seen" | "hasAttachment">> {
  const found = findLetter(folderPath, uid);
  found.seen = true;
  const { seen: _seen, hasAttachment: _hasAttachment, ...letter } = found;
  return letter;
}

export async function readLocalAttachment(
  folderPath: string,
  uid: number,
  index: number,
): Promise<{ filename: string; contentType: string; content: Buffer }> {
  const found = findLetter(folderPath, uid);
  const file = found.attachments[index];
  if (!file) throw new Error(missing);
  throw new Error(missing);
}

export async function setLocalLetterSeen(folderPath: string, uid: number, seen: boolean): Promise<void> {
  findLetter(folderPath, uid).seen = seen;
}

export async function deleteLocalLetter(folderPath: string, uid: number): Promise<void> {
  const folder = assertFolder(folderPath);
  const listed = sortFolders(folders);
  if (isTrashPath(folder, listed)) {
    boxes.set(folder, box(folder).filter((item) => item.uid !== uid));
    return;
  }
  const trash = listed.find((item) => item.special === "trash");
  if (!trash) throw new Error("Der Ordner passt nicht.");
  await moveLocalLetter(folder, uid, trash.path);
}

export async function moveLocalLetter(folderPath: string, uid: number, targetPath: string): Promise<void> {
  const folder = assertFolder(folderPath);
  const target = assertFolder(targetPath);
  if (folder === target) return;
  const source = box(folder);
  const index = source.findIndex((item) => item.uid === uid);
  if (index < 0) throw new Error(missing);
  const [moved] = source.splice(index, 1);
  if (!moved) throw new Error(missing);
  box(target).push(moved);
}

export async function sendLocalLetter(
  input: { to: string; subject: string; text: string; inReplyTo?: string; references?: string[] },
): Promise<void> {
  const to = assertAddress(input.to);
  const subject = input.subject.trim();
  const text = input.text.trim();
  if (!subject || subject.length > 200 || !text || text.length > 20000) {
    throw new Error("Bitte die Angaben prüfen.");
  }
  const sent = sentFolder(sortFolders(folders));
  if (!sent) return;
  const uid = nextUid;
  nextUid += 1;
  box(sent).push(letter({
    uid,
    from: "Masulino <info@masulino.de>",
    to,
    subject,
    date: new Date().toISOString(),
    seen: true,
    text,
    messageId: `<dummy-${uid}@example.test>`,
    references: input.references ?? [],
  }));
}

export async function replyLocalLetter(folderPath: string, uid: number, text: string): Promise<void> {
  const current = findLetter(folderPath, uid);
  const from = current.from.match(/<([^>]+)>/)?.[1] ?? current.from;
  const references = current.messageId ? [...current.references, current.messageId] : current.references;
  await sendLocalLetter({
    to: from,
    subject: replySubject(current.subject),
    text: text.trim(),
    inReplyTo: current.messageId || undefined,
    references,
  });
}
