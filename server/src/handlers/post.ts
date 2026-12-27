import {
  createFolder,
  deleteLetter,
  listFolders,
  listLetters,
  moveLetter,
  readAttachment,
  readLetter,
  replyLetter,
  sendLetter,
  setLetterSeen,
} from "@masulino/mailbox";
import {
  listMailboxAssets,
  promoPreview,
  readMailboxAssetPreview,
  readMailboxCompose,
  removeMailboxAsset,
  removeMailboxTemplate,
  saveMailboxAsset,
  saveMailboxSignature,
  saveMailboxTemplate,
  sendPromoMail,
  withSignature,
} from "@masulino/reservations";
import { randomUUID } from "node:crypto";
import { errorResponse, json } from "../errors";
import { resolveDefaultScope } from "../session";

function mailboxError(error: unknown): Response {
  if (error instanceof Error) {
    if (error.message.startsWith("Das Postfach")) {
      return json({ error: "unavailable", details: error.message }, 503);
    }
    if (
      error.message.startsWith("Bitte die Angaben")
      || error.message.startsWith("Die Empfänger")
      || error.message.startsWith("Der Ordner")
    ) {
      return json({ error: "validation", details: error.message }, 400);
    }
  }
  return errorResponse(error);
}

async function actor(request: Request) {
  const resolved = await resolveDefaultScope(request);
  return resolved.actor;
}

function folderOf(url: URL): string {
  return url.searchParams.get("folder") ?? "";
}

function beforeOf(url: URL): number | null {
  const raw = url.searchParams.get("before");
  if (!raw) return null;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new Error("Der Ordner passt nicht.");
  return value;
}

function uidOf(value: string): number {
  const uid = Number(value);
  if (!Number.isInteger(uid) || uid <= 0) throw new Error("Der Ordner passt nicht.");
  return uid;
}

export async function handlePostFolders(request: Request): Promise<Response> {
  try {
    return json({ folders: await listFolders(await actor(request)) });
  } catch (error) {
    return mailboxError(error);
  }
}

export async function handlePostFolderCreate(request: Request): Promise<Response> {
  try {
    const body = await request.json() as { name?: string };
    return json({ folders: await createFolder(await actor(request), body.name ?? "") });
  } catch (error) {
    return mailboxError(error);
  }
}

export async function handlePostMessages(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const page = await listLetters(await actor(request), folderOf(url), beforeOf(url));
    return json({
      messages: page.letters,
      nextBefore: page.nextBefore,
      total: page.total,
      unseen: page.unseen,
    });
  } catch (error) {
    return mailboxError(error);
  }
}

export async function handlePostMessage(request: Request, uidValue: string): Promise<Response> {
  try {
    const url = new URL(request.url);
    const letter = await readLetter(await actor(request), folderOf(url), uidOf(uidValue));
    return json({ message: letter });
  } catch (error) {
    return mailboxError(error);
  }
}

export async function handlePostAttachment(request: Request, uidValue: string, indexValue: string): Promise<Response> {
  try {
    const url = new URL(request.url);
    const index = Number(indexValue);
    if (!Number.isInteger(index) || index < 0) throw new Error("Der Ordner passt nicht.");
    const file = await readAttachment(await actor(request), folderOf(url), uidOf(uidValue), index);
    const disposition = file.contentType.startsWith("image/") ? "inline" : "attachment";
    return new Response(new Uint8Array(file.content), {
      headers: {
        "content-type": file.contentType,
        "content-disposition": `${disposition}; filename="${file.filename.replace(/["\r\n]/g, "")}"`,
      },
    });
  } catch (error) {
    return mailboxError(error);
  }
}

export async function handlePostMove(request: Request, uidValue: string): Promise<Response> {
  try {
    const body = await request.json() as { folder?: string; target?: string };
    await moveLetter(await actor(request), body.folder ?? "", uidOf(uidValue), body.target ?? "");
    return json({ ok: true });
  } catch (error) {
    return mailboxError(error);
  }
}

export async function handlePostSeen(request: Request, uidValue: string): Promise<Response> {
  try {
    const body = await request.json() as { folder?: string; seen?: boolean };
    if (typeof body.seen !== "boolean") throw new Error("Bitte die Angaben prüfen.");
    await setLetterSeen(await actor(request), body.folder ?? "", uidOf(uidValue), body.seen);
    return json({ ok: true });
  } catch (error) {
    return mailboxError(error);
  }
}

export async function handlePostDelete(request: Request, uidValue: string): Promise<Response> {
  try {
    const body = await request.json() as { folder?: string };
    await deleteLetter(await actor(request), body.folder ?? "", uidOf(uidValue));
    return json({ ok: true });
  } catch (error) {
    return mailboxError(error);
  }
}

export async function handlePostSend(request: Request): Promise<Response> {
  try {
    const current = await actor(request);
    const body = await request.json() as { to?: string; subject?: string; text?: string };
    const compose = await readMailboxCompose(current);
    await sendLetter(current, {
      to: body.to ?? "",
      subject: body.subject ?? "",
      text: withSignature(body.text ?? "", compose.signature),
    });
    return json({ ok: true });
  } catch (error) {
    return mailboxError(error);
  }
}

export async function handlePostReply(request: Request, uidValue: string): Promise<Response> {
  try {
    const current = await actor(request);
    const body = await request.json() as { folder?: string; text?: string };
    const compose = await readMailboxCompose(current);
    await replyLetter(current, body.folder ?? "", uidOf(uidValue), withSignature(body.text ?? "", compose.signature));
    return json({ ok: true });
  } catch (error) {
    return mailboxError(error);
  }
}

export async function handlePostCompose(request: Request): Promise<Response> {
  try {
    return json(await readMailboxCompose(await actor(request)));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handlePostSignatureSave(request: Request): Promise<Response> {
  try {
    const body = await request.json() as { signature?: string };
    const signature = await saveMailboxSignature({
      actor: await actor(request),
      body: body.signature ?? "",
      correlationId: randomUUID(),
    });
    return json({ signature });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handlePostTemplateSave(request: Request): Promise<Response> {
  try {
    const body = await request.json() as { id?: string; name?: string; subject?: string; text?: string };
    const template = await saveMailboxTemplate({
      actor: await actor(request),
      id: body.id,
      name: body.name ?? "",
      subject: body.subject ?? "",
      text: body.text ?? "",
      correlationId: randomUUID(),
    });
    return json({ template });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handlePostPromoPreview(request: Request): Promise<Response> {
  try {
    const current = await actor(request);
    await readMailboxCompose(current);
    const url = new URL(request.url);
    const kind = url.searchParams.get("kind") === "kita" ? "kita" : "birthday";
    const paket = url.searchParams.get("paket") === "Comfort" ? "Comfort" : "Deluxe";
    const mail = promoPreview(kind, paket);
    return json({ html: mail.html, subject: mail.subject, text: mail.text });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handlePostPromoSend(request: Request): Promise<Response> {
  try {
    const body = await request.json() as { kind?: string; to?: string; paket?: string };
    await sendPromoMail({
      actor: await actor(request),
      kind: body.kind === "kita" ? "kita" : "birthday",
      to: body.to ?? "",
      paket: body.paket,
    });
    return json({ ok: true });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("SMTP is not configured")) {
      return json({ error: "unavailable", details: "Der Mailversand ist nicht eingerichtet." }, 503);
    }
    return errorResponse(error);
  }
}

export async function handlePostAssets(request: Request): Promise<Response> {
  try {
    return json({ assets: await listMailboxAssets(await actor(request)) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handlePostAssetSave(request: Request): Promise<Response> {
  try {
    const body = await request.json() as { name?: string; contentType?: string; data?: string };
    const raw = body.data ?? "";
    const asset = await saveMailboxAsset({
      actor: await actor(request),
      name: body.name ?? "",
      contentType: body.contentType ?? "",
      data: Buffer.from(raw, "base64"),
      correlationId: randomUUID(),
    });
    return json({ asset });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handlePostAssetRemove(request: Request): Promise<Response> {
  try {
    const body = await request.json() as { id?: string };
    await removeMailboxAsset({
      actor: await actor(request),
      id: body.id ?? "",
      correlationId: randomUUID(),
    });
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handlePostAssetPreview(request: Request, id: string): Promise<Response> {
  try {
    const file = await readMailboxAssetPreview(await actor(request), id);
    return new Response(new Uint8Array(file.content), {
      headers: {
        "content-type": file.contentType,
        "cache-control": "private, max-age=60",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handlePostTemplateRemove(request: Request): Promise<Response> {
  try {
    const body = await request.json() as { id?: string };
    await removeMailboxTemplate({
      actor: await actor(request),
      id: body.id ?? "",
      correlationId: randomUUID(),
    });
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
