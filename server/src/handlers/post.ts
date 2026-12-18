import {
  listFolders,
  listLetters,
  moveLetter,
  readAttachment,
  readLetter,
  replyLetter,
  sendLetter,
} from "@masulino/mailbox";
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

export async function handlePostMessages(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const page = await listLetters(await actor(request), folderOf(url));
    return json({ messages: page.letters, truncated: page.truncated });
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
    return new Response(new Uint8Array(file.content), {
      headers: {
        "content-type": file.contentType,
        "content-disposition": `attachment; filename="${file.filename.replace(/["\r\n]/g, "")}"`,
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

export async function handlePostSend(request: Request): Promise<Response> {
  try {
    const body = await request.json() as { to?: string; subject?: string; text?: string };
    await sendLetter(await actor(request), {
      to: body.to ?? "",
      subject: body.subject ?? "",
      text: body.text ?? "",
    });
    return json({ ok: true });
  } catch (error) {
    return mailboxError(error);
  }
}

export async function handlePostReply(request: Request, uidValue: string): Promise<Response> {
  try {
    const body = await request.json() as { folder?: string; text?: string };
    await replyLetter(await actor(request), body.folder ?? "", uidOf(uidValue), body.text ?? "");
    return json({ ok: true });
  } catch (error) {
    return mailboxError(error);
  }
}
