import sanitizeHtml from "sanitize-html";

export type MailFolderSpecial = "inbox" | "sent" | "drafts" | "trash" | "junk";

export type MailFolder = {
  path: string;
  name: string;
  special: MailFolderSpecial | null;
};

export const systemFolderOrder: MailFolderSpecial[] = ["inbox", "sent", "drafts", "trash", "junk"];

export const systemFolderLabels: Record<MailFolderSpecial, string> = {
  inbox: "Posteingang",
  sent: "Gesendet",
  drafts: "Entwürfe",
  trash: "Papierkorb",
  junk: "Spam",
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
  contentType: string;
  inline: boolean;
};

/** How many letters one scroll step loads. Newest first. */
export const letterPageSize = 40;

/** Prefer SELECT exists when STATUS reports a different message count. */
export function folderMessageCount(statusMessages: number | undefined, exists: number | undefined): number {
  if (typeof exists === "number" && Number.isInteger(exists) && exists >= 0) {
    if (statusMessages !== exists) return exists;
    return exists;
  }
  return typeof statusMessages === "number" && Number.isInteger(statusMessages) && statusMessages >= 0
    ? statusMessages
    : 0;
}

export function isTrashPath(path: string, folders: MailFolder[]): boolean {
  const trash = folders.find((folder) => folder.special === "trash");
  if (!trash) return false;
  if (path === trash.path) return true;
  return path.startsWith(`${trash.path}/`) || path.startsWith(`${trash.path}.`) || path.startsWith(`${trash.path}\\`);
}

export function sortLetters<T extends { date: string; uid?: number }>(letters: T[]): T[] {
  return [...letters].sort((left, right) => {
    const byDate = right.date.localeCompare(left.date);
    if (byDate !== 0) return byDate;
    return (right.uid ?? 0) - (left.uid ?? 0);
  });
}

/** IMAP sequence window. `before` is the last sequence already shown, exclusive. */
export function sequenceWindow(
  total: number,
  before: number | null,
  size = letterPageSize,
): { start: number; end: number } | null {
  if (!Number.isInteger(total) || total < 1) return null;
  const end = before == null ? total : Math.min(before, total);
  if (!Number.isInteger(end) || end < 1) return null;
  return { start: Math.max(1, end - size + 1), end };
}

export function nextSequenceBefore(window: { start: number } | null): number | null {
  if (!window || window.start <= 1) return null;
  return window.start - 1;
}

const reservationSubject = /buchung|reservierung|anfrage|stornierung/i;

export function isReservationSubject(subject: string): boolean {
  return reservationSubject.test(subject);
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

function folderLeaf(path: string, name: string): string {
  const leaf = name.trim();
  if (leaf && leaf !== path) return leaf;
  if (path.includes("/")) return path.split("/").filter(Boolean).at(-1) || path;
  if (path.includes("\\")) return path.split("\\").filter(Boolean).at(-1) || path;
  return leaf || path;
}

function isNestedFolder(path: string, name: string): boolean {
  if (path.toUpperCase() === "INBOX") return false;
  const leaf = folderLeaf(path, name);
  if (!leaf || path === leaf) return false;
  return path.endsWith(`/${leaf}`) || path.endsWith(`.${leaf}`) || path.endsWith(`\\${leaf}`);
}

function inferSpecial(path: string, name: string): MailFolder["special"] {
  if (path.toUpperCase() === "INBOX") return "inbox";
  if (isNestedFolder(path, name)) return null;
  const token = folderLeaf(path, name).trim().toLowerCase();
  if (token === "inbox" || token === "posteingang") return "inbox";
  if (/^(sent|gesendet|sent items|sent messages)$/i.test(token)) return "sent";
  if (/^(drafts?|entwürfe|entwuerfe)$/i.test(token)) return "drafts";
  if (/^(trash|papierkorb|deleted|deleted items|deleted messages|gelöscht|geloescht)$/i.test(token)) return "trash";
  if (/^(junk|spam)$/i.test(token)) return "junk";
  return null;
}

const canonicalFolderNames: Record<MailFolderSpecial, string[]> = {
  inbox: ["inbox", "posteingang"],
  sent: ["gesendet", "sent", "sent items", "sent messages"],
  drafts: ["entwürfe", "entwuerfe", "drafts", "draft"],
  trash: ["papierkorb", "trash", "deleted messages", "deleted items", "gelöscht", "geloescht", "deleted"],
  junk: ["spam", "junk"],
};

function pickCanonicalFolder<T extends { path: string; name: string; rawName?: string }>(
  role: MailFolderSpecial,
  matches: T[],
): T | undefined {
  if (role === "inbox") {
    return matches.find((folder) => folder.path.toUpperCase() === "INBOX") ?? matches[0];
  }
  for (const label of canonicalFolderNames[role]) {
    const hit = matches.find((folder) => (folder.rawName ?? folderLeaf(folder.path, folder.name)).toLowerCase() === label);
    if (hit) return hit;
  }
  return matches[0];
}

/** German labels for system folders, original names for custom folders. */
export function presentFolder(folder: { path: string; name: string; special: MailFolder["special"] }): MailFolder {
  const nested = isNestedFolder(folder.path, folder.name);
  const special = nested ? null : (folder.special ?? inferSpecial(folder.path, folder.name));
  const leaf = folderLeaf(folder.path, folder.name);
  return {
    path: folder.path,
    name: special ? systemFolderLabels[special] : leaf || folder.path,
    special,
  };
}

export function sortFolders(folders: MailFolder[]): MailFolder[] {
  const presented = folders.map((folder) => {
    const shown = presentFolder(folder);
    return { ...shown, rawName: folderLeaf(folder.path, folder.name) || folder.path };
  });
  const used = new Set<string>();
  const system = systemFolderOrder.flatMap((special) => {
    const matches = presented.filter((folder) => folder.special === special);
    const canonical = pickCanonicalFolder(special, matches);
    if (!canonical) return [];
    used.add(canonical.path);
    return [{ path: canonical.path, name: systemFolderLabels[special], special }];
  });
  const custom = presented
    .filter((folder) => !used.has(folder.path))
    .map((folder) => ({ path: folder.path, name: folder.rawName, special: null }))
    .sort((left, right) => left.name.localeCompare(right.name, "de"));
  return [...system, ...custom];
}

export function assertNewFolderName(value: string, existing: MailFolder[]): string {
  const name = value.trim();
  if (!name || name.length > 80 || /[\r\n\0/\\]/.test(name)) {
    throw new Error("Der Ordner passt nicht.");
  }
  const taken = new Set(
    existing.flatMap((folder) => [folder.path, folder.name, folder.special ? systemFolderLabels[folder.special] : ""])
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean),
  );
  for (const label of Object.values(systemFolderLabels)) taken.add(label.toLowerCase());
  taken.add("inbox");
  taken.add("junk");
  taken.add("spam");
  if (taken.has(name.toLowerCase())) {
    throw new Error("Der Ordner besteht schon.");
  }
  return name;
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

const urlPattern = /https?:\/\/[^\s<>"']+/gi;

export type TextPart = { kind: "text" | "link"; value: string };

/** Splits plain text so web addresses can become links. Trailing punctuation stays text. */
export function textParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(urlPattern)) {
    const raw = match[0];
    const index = match.index ?? 0;
    const value = raw.replace(/[),.;:!?]+$/g, "");
    if (index > last) parts.push({ kind: "text", value: text.slice(last, index) });
    if (value) parts.push({ kind: "link", value });
    const tail = raw.slice(value.length);
    if (tail) parts.push({ kind: "text", value: tail });
    last = index + raw.length;
  }
  if (last < text.length) parts.push({ kind: "text", value: text.slice(last) });
  if (parts.length === 0) parts.push({ kind: "text", value: text });
  return parts;
}

function cidToken(value: string): string {
  return value.replace(/^cid:/i, "").replace(/^<|>$/g, "").trim().toLowerCase();
}

function applyCid(html: string, cidUrls: ReadonlyMap<string, string>): string {
  let next = html;
  for (const [key, url] of cidUrls) {
    const token = cidToken(key).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (!token) continue;
    next = next.replace(new RegExp(`cid:${token}`, "gi"), url);
  }
  return next;
}

export type PreparedHtml = { html: string; hasRemoteImages: boolean };

/** Keeps letter markup, drops scripts and foreign styles, parks remote images. */
export function prepareLetterHtml(
  source: string,
  cidUrls: ReadonlyMap<string, string>,
): PreparedHtml | null {
  let hasRemoteImages = false;
  const html = sanitizeHtml(applyCid(source, cidUrls), {
    allowedTags: [...sanitizeHtml.defaults.allowedTags, "img", "h1", "h2", "span"],
    allowedAttributes: {
      ...sanitizeHtml.defaults.allowedAttributes,
      a: ["href", "name", "target", "rel"],
      img: ["src", "alt", "width", "height", "data-src"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    allowedSchemesByTag: { img: ["http", "https", "data"] },
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    transformTags: {
      a: sanitizeHtml.simpleTransform("a", { rel: "noreferrer noopener", target: "_blank" }),
      img: (_tag, attribs) => {
        const src = attribs.src ?? "";
        const next: Record<string, string> = {};
        if (attribs.alt) next.alt = attribs.alt;
        if (attribs.width) next.width = attribs.width;
        if (attribs.height) next.height = attribs.height;
        if (/^https?:/i.test(src)) {
          hasRemoteImages = true;
          next["data-src"] = src;
        } else if (src.startsWith("data:image/")) {
          next.src = src;
        }
        return { tagName: "img", attribs: next };
      },
    },
  }).trim();
  if (!html) return null;
  return { html, hasRemoteImages };
}

/** Puts parked remote image addresses back into src. */
export function showRemoteImages(html: string): string {
  return html.replace(/<img\b[^>]*>/gi, (tag) => {
    const found = /\sdata-src=(["'])(https?:\/\/[^"']*)\1/i.exec(tag);
    if (!found) return tag;
    const without = tag.replace(/\sdata-src=(["'])https?:\/\/[^"']*\1/i, "");
    if (/\ssrc\s*=/.test(without)) return without;
    return without.replace(/<img\b/i, `<img src=${found[1]}${found[2]}${found[1]}`);
  });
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
