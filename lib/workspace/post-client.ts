import type { ApiFailure, ApiSuccess } from "@/lib/workspace/it-client";

export type PostFolder = {
  path: string;
  name: string;
  special: "inbox" | "sent" | "drafts" | "trash" | "junk" | null;
};

export type PostSummary = {
  uid: number;
  from: string;
  subject: string;
  date: string;
  seen: boolean;
  hasAttachment: boolean;
};

export type PostAttachment = {
  index: number;
  filename: string;
  size: number;
  contentType: string;
  inline: boolean;
};

export type PostLetter = {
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
  attachments: PostAttachment[];
};

async function request<T>(path: string, init?: RequestInit): Promise<ApiSuccess<T> | ApiFailure> {
  try {
    const response = await fetch(path, {
      credentials: "include",
      headers: {
        accept: "application/json",
        ...(init?.body ? { "content-type": "application/json" } : {}),
      },
      ...init,
    });
    const data = (await response.json()) as T & { error?: string; details?: unknown };
    if (!response.ok) return { ok: false, error: data.error ?? "generic", details: data.details };
    return { ok: true, data };
  } catch {
    return { ok: false, error: "offline" };
  }
}

function post<T>(path: string, body: unknown) {
  return request<T>(path, { method: "POST", body: JSON.stringify(body) });
}

export function describePostFailure(error: string, details?: unknown): string {
  const detail = typeof details === "string" ? details : "";
  if (error === "offline") return "Die API ist nicht erreichbar.";
  if (error === "forbidden") return "Kein Zugriff.";
  if (error === "unavailable") return detail || "Das Postfach ist gerade nicht erreichbar.";
  if (error === "validation") return detail || "Bitte die Angaben prüfen.";
  return "Das hat nicht geklappt.";
}

export function fetchPostFolders() {
  return request<{ folders: PostFolder[] }>("/api/post/folders");
}

export function createPostFolder(name: string) {
  return post<{ folders: PostFolder[] }>("/api/post/folders", { name });
}

export function fetchPostMessages(folder: string, before?: number | null) {
  const params = new URLSearchParams({ folder });
  if (before) params.set("before", String(before));
  return request<{ messages: PostSummary[]; nextBefore: number | null }>(
    `/api/post/messages?${params.toString()}`,
  );
}

export function fetchPostMessage(folder: string, uid: number) {
  return request<{ message: PostLetter }>(
    `/api/post/messages/${uid}?folder=${encodeURIComponent(folder)}`,
  );
}

export function movePostMessage(folder: string, uid: number, target: string) {
  return post<{ ok: true }>(`/api/post/messages/${uid}`, { folder, target });
}

export function sendPostMessage(input: { to: string; subject: string; text: string }) {
  return post<{ ok: true }>("/api/post/send", input);
}

export function replyPostMessage(folder: string, uid: number, text: string) {
  return post<{ ok: true }>(`/api/post/messages/${uid}/reply`, { folder, text });
}

export function postAttachmentHref(folder: string, uid: number, index: number): string {
  return `/api/post/messages/${uid}/attachments/${index}?folder=${encodeURIComponent(folder)}`;
}

export type PostTemplate = {
  id: string;
  name: string;
  subject: string;
  text: string;
};

export function fetchPostCompose() {
  return request<{ signature: string; templates: PostTemplate[] }>("/api/post/compose");
}

export function savePostSignature(signature: string) {
  return request<{ signature: string }>("/api/post/signature", {
    method: "PUT",
    body: JSON.stringify({ signature }),
  });
}

export function savePostTemplate(input: { id?: string; name: string; subject: string; text: string }) {
  return request<{ template: PostTemplate }>("/api/post/templates", {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function removePostTemplate(id: string) {
  return request<{ ok: true }>("/api/post/templates", {
    method: "DELETE",
    body: JSON.stringify({ id }),
  });
}
