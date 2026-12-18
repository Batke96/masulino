export type MailFolder = {
  path: string;
  name: string;
  special: "inbox" | "sent" | "drafts" | "trash" | "junk" | null;
};

export type MailSummary = {
  uid: number;
  from: string;
  subject: string;
  date: string;
  seen: boolean;
  hasAttachment: boolean;
};

export type MailAttachment = {
  index: number;
  filename: string;
  size: number;
};

const newestLimit = 100;

export function sortLetters<T extends { seen: boolean; date: string }>(letters: T[]): T[] {
  return [...letters].sort((left, right) => {
    if (left.seen !== right.seen) return left.seen ? 1 : -1;
    return right.date.localeCompare(left.date);
  });
}

export function newestLetters<T extends { seen: boolean; date: string }>(letters: T[]): { letters: T[]; truncated: boolean } {
  const sorted = sortLetters(letters);
  return {
    letters: sorted.slice(0, newestLimit),
    truncated: sorted.length > newestLimit,
  };
}

export function sentFolder(folders: MailFolder[]): string | null {
  return folders.find((folder) => folder.special === "sent")?.path
    ?? folders.find((folder) => /sent|gesendet/i.test(folder.path))?.path
    ?? null;
}

export function specialUse(flag: string | undefined): MailFolder["special"] {
  if (flag === "\\Inbox") return "inbox";
  if (flag === "\\Sent") return "sent";
  if (flag === "\\Drafts") return "drafts";
  if (flag === "\\Trash") return "trash";
  if (flag === "\\Junk") return "junk";
  return null;
}

export function plainText(text: string | undefined, html: string | undefined): string {
  const source = text?.trim() ? text : html ?? "";
  return source
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function replySubject(subject: string): string {
  const trimmed = subject.trim();
  if (/^re:/i.test(trimmed)) return trimmed;
  return trimmed ? `Re: ${trimmed}` : "Re:";
}

const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function assertAddress(value: string): string {
  const address = value.trim();
  if (!email.test(address) || address.length > 200) {
    throw new Error("Die Empfängeradresse passt nicht.");
  }
  return address;
}

export function assertFolder(value: string): string {
  const folder = value.trim();
  if (!folder || folder.length > 200 || /[\r\n\0]/.test(folder)) {
    throw new Error("Der Ordner passt nicht.");
  }
  return folder;
}
