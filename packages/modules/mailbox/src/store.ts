import { requirePermission, type ActorContext } from "@masulino/core";
import { ImapFlow } from "imapflow";
import { simpleParser, type Attachment } from "mailparser";
import { sendSmtpMail } from "@masulino/reservations";
import { readMailboxConfig } from "./config";
import {
  assertAddress,
  assertFolder,
  assertNewFolderName,
  nextSequenceBefore,
  plainText,
  prepareLetterHtml,
  replySubject,
  sentFolder,
  sequenceWindow,
  sortFolders,
  sortLetters,
  specialUse,
  type MailAttachment,
  type MailFolder,
  type MailSummary,
} from "./letters";

export type MailLetter = {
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
};

const unreachable = "Das Postfach ist gerade nicht erreichbar.";

async function withClient<T>(work: (client: ImapFlow) => Promise<T>): Promise<T> {
  const config = readMailboxConfig();
  const client = new ImapFlow({
    host: config.host,
    port: config.port,
    secure: true,
    auth: { user: config.user, pass: config.pass },
    logger: false,
  });
  try {
    await client.connect();
    return await work(client);
  } catch (error) {
    if (error instanceof Error && (error.message.startsWith("Das Postfach") || error.message.startsWith("Die Empfänger") || error.message.startsWith("Der Ordner") || error.message.startsWith("Bitte die Angaben"))) {
      throw error;
    }
    console.error(error);
    throw new Error(unreachable);
  } finally {
    await client.logout().catch(() => undefined);
  }
}

function addressLine(entry: { name?: string; address?: string } | undefined): string {
  if (!entry?.address) return "";
  return entry.name ? `${entry.name} <${entry.address}>` : entry.address;
}

const maxInlineImage = 1_500_000;

function cidDataUrl(item: Attachment): string | null {
  if (!item.contentType.startsWith("image/") || item.content.length > maxInlineImage) return null;
  return `data:${item.contentType};base64,${item.content.toString("base64")}`;
}

function hasAttachment(node: { disposition?: string; childNodes?: unknown[] } | undefined): boolean {
  if (!node) return false;
  if (node.disposition?.toLowerCase() === "attachment") return true;
  return (node.childNodes ?? []).some((child) => hasAttachment(child as { disposition?: string; childNodes?: unknown[] }));
}

function guard(actor: ActorContext): void {
  requirePermission(actor, "core.records.manage");
}

export async function listFolders(actor: ActorContext): Promise<MailFolder[]> {
  guard(actor);
  return withClient(async (client) => {
    const listed = await client.list();
    return sortFolders(
      listed
        .filter((box) => !box.flags?.has("\\Noselect"))
        .map((box) => ({
          path: box.path,
          name: box.name || box.path,
          special: specialUse(box.specialUse),
        })),
    );
  });
}

export async function createFolder(actor: ActorContext, nameValue: string): Promise<MailFolder[]> {
  guard(actor);
  return withClient(async (client) => {
    const listed = await client.list();
    const existing = sortFolders(
      listed
        .filter((box) => !box.flags?.has("\\Noselect"))
        .map((box) => ({
          path: box.path,
          name: box.name || box.path,
          special: specialUse(box.specialUse),
        })),
    );
    const name = assertNewFolderName(nameValue, existing);
    await client.mailboxCreate(name);
    const next = await client.list();
    return sortFolders(
      next
        .filter((box) => !box.flags?.has("\\Noselect"))
        .map((box) => ({
          path: box.path,
          name: box.name || box.path,
          special: specialUse(box.specialUse),
        })),
    );
  });
}

export async function listLetters(
  actor: ActorContext,
  folderPath: string,
  before: number | null = null,
): Promise<{ letters: MailSummary[]; nextBefore: number | null }> {
  guard(actor);
  const folder = assertFolder(folderPath);
  return withClient(async (client) => {
    const lock = await client.getMailboxLock(folder);
    try {
      const status = await client.status(folder, { messages: true });
      const total = status ? status.messages ?? 0 : 0;
      const window = sequenceWindow(total, before);
      if (!window) return { letters: [], nextBefore: null };
      const found: MailSummary[] = [];
      const seen = new Set<number>();
      for await (const message of client.fetch(`${window.start}:${window.end}`, {
        uid: true,
        envelope: true,
        flags: true,
        bodyStructure: true,
      })) {
        if (seen.has(message.uid)) continue;
        seen.add(message.uid);
        const date = message.envelope?.date;
        found.push({
          uid: message.uid,
          from: addressLine(message.envelope?.from?.[0]),
          subject: message.envelope?.subject || "(ohne Betreff)",
          date: date ? new Date(date).toISOString() : "",
          seen: message.flags?.has("\\Seen") ?? false,
          hasAttachment: hasAttachment(message.bodyStructure),
        });
      }
      return { letters: sortLetters(found), nextBefore: nextSequenceBefore(window) };
    } finally {
      lock.release();
    }
  });
}

export async function readLetter(actor: ActorContext, folderPath: string, uid: number): Promise<MailLetter> {
  guard(actor);
  const folder = assertFolder(folderPath);
  return withClient(async (client) => {
    const lock = await client.getMailboxLock(folder);
    try {
      const message = await client.fetchOne(String(uid), { uid: true, envelope: true, source: true }, { uid: true });
      if (!message || !message.source) throw new Error(unreachable);
      const parsed = await simpleParser(message.source);
      await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
      const references = Array.isArray(parsed.references)
        ? parsed.references
        : parsed.references ? [parsed.references] : [];
      const cidUrls = new Map<string, string>();
      const attachments: MailAttachment[] = parsed.attachments.map((item, index) => {
        const contentType = item.contentType || "application/octet-stream";
        const embedded = item.cid ? cidDataUrl(item) : null;
        if (item.cid && embedded) cidUrls.set(item.cid, embedded);
        return {
          index,
          filename: item.filename || `Anhang ${index + 1}`,
          size: item.size,
          contentType,
          inline: Boolean(embedded),
        };
      });
      const rawHtml = typeof parsed.html === "string" ? parsed.html : "";
      const prepared = rawHtml ? prepareLetterHtml(rawHtml, cidUrls) : null;
      return {
        uid: message.uid,
        from: addressLine(message.envelope?.from?.[0]) || parsed.from?.text || "",
        to: parsed.to && !Array.isArray(parsed.to) ? parsed.to.text : "",
        subject: message.envelope?.subject || parsed.subject || "(ohne Betreff)",
        date: message.envelope?.date ? new Date(message.envelope.date).toISOString() : "",
        text: plainText(parsed.text, rawHtml || undefined),
        html: prepared?.html ?? null,
        hasRemoteImages: prepared?.hasRemoteImages ?? false,
        messageId: parsed.messageId || message.envelope?.messageId || "",
        references,
        attachments,
      };
    } finally {
      lock.release();
    }
  });
}

export async function readAttachment(
  actor: ActorContext,
  folderPath: string,
  uid: number,
  index: number,
): Promise<{ filename: string; contentType: string; content: Buffer }> {
  guard(actor);
  const folder = assertFolder(folderPath);
  return withClient(async (client) => {
    const lock = await client.getMailboxLock(folder);
    try {
      const message = await client.fetchOne(String(uid), { source: true }, { uid: true });
      if (!message || !message.source) throw new Error(unreachable);
      const parsed = await simpleParser(message.source);
      const item = parsed.attachments[index] as Attachment | undefined;
      if (!item) throw new Error(unreachable);
      return {
        filename: item.filename || `Anhang ${index + 1}`,
        contentType: item.contentType || "application/octet-stream",
        content: item.content,
      };
    } finally {
      lock.release();
    }
  });
}

export async function moveLetter(actor: ActorContext, folderPath: string, uid: number, targetPath: string): Promise<void> {
  guard(actor);
  const folder = assertFolder(folderPath);
  const target = assertFolder(targetPath);
  await withClient(async (client) => {
    const lock = await client.getMailboxLock(folder);
    try {
      await client.messageMove(String(uid), target, { uid: true });
    } finally {
      lock.release();
    }
  });
}

export async function sendLetter(
  actor: ActorContext,
  input: { to: string; subject: string; text: string; inReplyTo?: string; references?: string[] },
): Promise<void> {
  guard(actor);
  const to = assertAddress(input.to);
  const subject = input.subject.trim();
  const text = input.text.trim();
  if (!subject || subject.length > 200 || !text || text.length > 20000) {
    throw new Error("Bitte die Angaben prüfen.");
  }
  const raw = await sendSmtpMail({
    to,
    subject,
    text,
    inReplyTo: input.inReplyTo,
    references: input.references,
  });
  const folders = await listFolders(actor);
  const sent = sentFolder(folders);
  if (!sent) return;
  await withClient(async (client) => {
    await client.append(sent, raw, ["\\Seen"]);
  }).catch(() => undefined);
}

export async function replyLetter(actor: ActorContext, folderPath: string, uid: number, text: string): Promise<void> {
  guard(actor);
  const letter = await readLetter(actor, folderPath, uid);
  const from = letter.from.match(/<([^>]+)>/)?.[1] ?? letter.from;
  const address = assertAddress(from);
  const references = letter.messageId ? [...letter.references, letter.messageId] : letter.references;
  await sendLetter(actor, {
    to: address,
    subject: replySubject(letter.subject),
    text: text.trim(),
    inReplyTo: letter.messageId || undefined,
    references,
  });
}
