"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent as ReactDragEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { FileText, Folder, Inbox, Mail, Paperclip, Send, ShieldAlert, Trash2, type LucideIcon } from "lucide-react";
import { Block } from "@/components/ui/block";
import { GlideSelect } from "@/components/ui/glide-select";
import { ActionButton, RowAction } from "@/components/ui/row-action";
import { toast } from "sonner";
import {
  createPostFolder,
  deletePostMessage,
  describePostFailure,
  fetchPostCompose,
  fetchPostFolders,
  fetchPostMessage,
  fetchPostMessages,
  movePostMessage,
  postAttachmentHref,
  replyPostMessage,
  sendPostMessage,
  setPostMessageSeen,
  type PostAttachment,
  type PostFolder,
  type PostLetter,
  type PostSummary,
  type PostTemplate,
} from "@/lib/workspace/post-client";

import "./post.css";

type Draft = { mode: "new" | "reply"; to: string; subject: string; text: string };
type TextPart = { kind: "text" | "link"; value: string };

const LIST_START = 352;
const MIN_LIST = 240;
const MIN_READ = 280;
const FOLDER_SCROLL_EDGE = 40;
const FOLDER_SCROLL_STEP = 12;
const urlPattern = /https?:\/\/[^\s<>"']+/gi;

function stamp(value: string): string {
  if (!value) return "";
  return new Date(value).toLocaleString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function senderName(from: string): string {
  const trimmed = from.trim();
  if (!trimmed) return "Unbekannt";
  const named = trimmed.match(/^(.*)<[^>]*>\s*$/);
  const raw = (named?.[1] ?? trimmed).trim().replace(/^["']+|["']+$/g, "");
  return raw || trimmed;
}

function senderMark(from: string): string {
  const name = senderName(from);
  return (name.charAt(0) || "?").toLocaleUpperCase("de-DE");
}

function setLetterDragImage(event: ReactDragEvent<HTMLButtonElement>, from: string, subject: string) {
  const chip = document.createElement("div");
  chip.className = "post-drag-chip";
  const mark = document.createElement("span");
  mark.className = "post-drag-chip-mark";
  mark.textContent = senderMark(from);
  const label = document.createElement("span");
  label.className = "post-drag-chip-label";
  label.textContent = subject.trim() || "Ohne Betreff";
  chip.appendChild(mark);
  chip.appendChild(label);
  document.body.appendChild(chip);
  event.dataTransfer.setDragImage(chip, 18, 18);
  window.setTimeout(() => chip.remove(), 0);
}

function clampList(width: number, total: number): number {
  const min = Math.min(MIN_LIST, Math.max(160, total * 0.34));
  const max = Math.max(min, total - MIN_READ);
  return Math.min(Math.max(width, min), max);
}

function listReachedEnd(tiles: HTMLElement, sentinel: HTMLElement): boolean {
  const margin = 160;
  if (tiles.scrollHeight > tiles.clientHeight + 1) {
    return tiles.scrollTop + tiles.clientHeight >= tiles.scrollHeight - margin;
  }
  const page = document.getElementById("main-scroll");
  if (page && page.scrollHeight > page.clientHeight + 1) {
    const view = page.getBoundingClientRect();
    return sentinel.getBoundingClientRect().top <= view.bottom + margin;
  }
  return sentinel.getBoundingClientRect().top <= window.innerHeight + margin;
}

function textParts(text: string): TextPart[] {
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

function showRemoteImages(html: string): string {
  return html.replace(/<img\b[^>]*>/gi, (tag) => {
    const found = /\sdata-src=(["'])(https?:\/\/[^"']*)\1/i.exec(tag);
    if (!found) return tag;
    const without = tag.replace(/\sdata-src=(["'])https?:\/\/[^"']*\1/i, "");
    if (/\ssrc\s*=/.test(without)) return without;
    return without.replace(/<img\b/i, `<img src=${found[1]}${found[2]}${found[1]}`);
  });
}

function letterDocument(html: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><base target="_blank"><style>html,body{margin:0;background:Canvas;color:CanvasText;font:16px/1.45 system-ui,sans-serif;overflow-wrap:anywhere}img,table,video{max-width:100%;height:auto}a{color:LinkText}pre{white-space:pre-wrap}</style></head><body>${html}</body></html>`;
}

function isImageFile(file: PostAttachment): boolean {
  return file.contentType.startsWith("image/");
}

function filesInHead(letter: PostLetter): PostAttachment[] {
  if (!letter.html) return letter.attachments;
  return letter.attachments.filter((file) => !file.inline);
}

const folderIcons: Record<NonNullable<PostFolder["special"]>, LucideIcon> = {
  inbox: Inbox,
  sent: Send,
  drafts: FileText,
  trash: Trash2,
  junk: ShieldAlert,
};

function FolderButton({
  item,
  current,
  dropPath,
  onChoose,
  onDropLetter,
  onDragOverFolder,
}: {
  item: PostFolder;
  current: string;
  dropPath: string;
  onChoose: (path: string) => void;
  onDropLetter: (path: string) => void;
  onDragOverFolder: (path: string) => void;
}) {
  const Icon = item.special ? folderIcons[item.special] : Folder;
  const active = item.path === current;
  return (
    <button
      type="button"
      className={dropPath === item.path ? "post-folder post-folder-drop" : "post-folder"}
      aria-current={active ? "true" : undefined}
      onClick={() => onChoose(item.path)}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        onDragOverFolder(item.path === current ? "" : item.path);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        onDragOverFolder("");
      }}
      onDrop={(event) => {
        event.preventDefault();
        if (item.path === current) return;
        onDropLetter(item.path);
      }}
    >
      <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
      <span>{item.name}</span>
    </button>
  );
}

export function Postfach() {
  const [folders, setFolders] = useState<PostFolder[]>([]);
  const [folder, setFolder] = useState("");
  const [letters, setLetters] = useState<PostSummary[]>([]);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [total, setTotal] = useState(0);
  const [unseen, setUnseen] = useState(0);
  const [armedUid, setArmedUid] = useState<number | null>(null);
  const [armSeq, setArmSeq] = useState(0);
  const [letter, setLetter] = useState<PostLetter | null>(null);
  const [imagesOn, setImagesOn] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [listWidth, setListWidth] = useState(LIST_START);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [dropPath, setDropPath] = useState("");
  const [templates, setTemplates] = useState<PostTemplate[]>([]);
  const [signature, setSignature] = useState("");
  const dragUid = useRef<number | null>(null);
  const splitRef = useRef<HTMLDivElement>(null);
  const tilesRef = useRef<HTMLDivElement>(null);
  const foldersRef = useRef<HTMLElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const listWidthRef = useRef(LIST_START);
  const stopDrag = useRef<(() => void) | null>(null);
  const dragY = useRef<number | null>(null);
  const folderScroll = useRef<number | null>(null);
  const loadGen = useRef(0);
  const paging = useRef(false);
  const hold = useRef(false);
  const loadOlderRef = useRef<(path: string, before: number) => void>(() => {});
  const nextBeforeRef = useRef<number | null>(null);
  nextBeforeRef.current = nextBefore;

  async function loadFolders(keep = false) {
    const result = await fetchPostFolders();
    setLoaded(true);
    if (!result.ok) {
      setNotice(describePostFailure(result.error, result.details));
      return;
    }
    setFolders(result.data.folders);
    if (keep && result.data.folders.some((item) => item.path === folder)) return;
    const inbox = result.data.folders.find((item) => item.special === "inbox")
      ?? result.data.folders.find((item) => item.path.toUpperCase() === "INBOX")
      ?? result.data.folders[0];
    if (inbox) setFolder(inbox.path);
    else setNotice("Das Postfach hat keine Ordner.");
  }

  async function loadLetters(path: string, before?: number | null) {
    const fresh = !before;
    if (fresh) {
      hold.current = true;
      loadGen.current += 1;
      nextBeforeRef.current = null;
      setNextBefore(null);
    }
    const gen = loadGen.current;
    try {
      const result = await fetchPostMessages(path, before);
      if (gen !== loadGen.current) return;
      if (!result.ok) {
        setNotice(describePostFailure(result.error, result.details));
        if (!before) {
          setLetters([]);
          setTotal(0);
          setUnseen(0);
        }
        nextBeforeRef.current = null;
        setNextBefore(null);
        return;
      }
      setNotice("");
      setLetters((rows) => {
        const incoming = result.data.messages.filter((row, index, list) => list.findIndex((item) => item.uid === row.uid) === index);
        if (!before) return incoming;
        const seen = new Set(rows.map((row) => row.uid));
        return [...rows, ...incoming.filter((row) => !seen.has(row.uid))];
      });
      nextBeforeRef.current = result.data.nextBefore;
      setNextBefore(result.data.nextBefore);
      setTotal(result.data.total);
      setUnseen(result.data.unseen);
    } finally {
      if (fresh && gen === loadGen.current) hold.current = false;
    }
  }

  async function loadOlder(path: string, before: number) {
    if (paging.current) return;
    paging.current = true;
    setLoadingMore(true);
    try {
      await loadLetters(path, before);
    } finally {
      paging.current = false;
      setLoadingMore(false);
    }
  }

  loadOlderRef.current = (path, before) => {
    void loadOlder(path, before);
  };

  useEffect(() => {
    void loadFolders();
    void fetchPostCompose().then((result) => {
      if (!result.ok) return;
      setTemplates(result.data.templates);
      setSignature(result.data.signature);
    });
    return () => {
      stopDrag.current?.();
      stopFolderScroll();
    };
  }, []);

  useEffect(() => {
    if (!folder) return;
    setLetter(null);
    setDraft(null);
    setQuery("");
    void loadLetters(folder);
  }, [folder]);

  useEffect(() => {
    setImagesOn(false);
  }, [letter?.uid]);

  useEffect(() => {
    const tiles = tilesRef.current;
    const sentinel = sentinelRef.current;
    if (!tiles || !sentinel || nextBefore == null) return;
    const check = () => {
      const before = nextBeforeRef.current;
      if (before == null || hold.current || paging.current) return;
      if (!listReachedEnd(tiles, sentinel)) return;
      loadOlderRef.current(folder, before);
    };
    const observer = new IntersectionObserver(() => check(), { root: tiles, rootMargin: "160px" });
    observer.observe(sentinel);
    tiles.addEventListener("scroll", check, { passive: true });
    const page = document.getElementById("main-scroll");
    page?.addEventListener("scroll", check, { passive: true });
    check();
    return () => {
      observer.disconnect();
      tiles.removeEventListener("scroll", check);
      page?.removeEventListener("scroll", check);
    };
  }, [folder, nextBefore, letters.length, loaded, notice]);

  useLayoutEffect(() => {
    const split = splitRef.current;
    if (!split) return;
    const apply = () => {
      const next = clampList(listWidthRef.current, split.getBoundingClientRect().width);
      listWidthRef.current = next;
      split.style.setProperty("--post-list", `${next}px`);
      setListWidth(next);
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(split);
    return () => observer.disconnect();
  }, [loaded, notice]);

  function onGripDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    const pointerId = event.pointerId;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const split = splitRef.current;
      if (!split) return;
      const bounds = split.getBoundingClientRect();
      const width = clampList(ev.clientX - bounds.left, bounds.width);
      listWidthRef.current = width;
      split.style.setProperty("--post-list", `${width}px`);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      stop();
      setListWidth(listWidthRef.current);
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      stopDrag.current = null;
    };
    stopDrag.current = stop;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    try {
      event.currentTarget.setPointerCapture(pointerId);
    } catch {
      /* The window listeners still follow the pointer. */
    }
  }

  function setSplitWidth(next: number) {
    const split = splitRef.current;
    if (!split) return;
    const width = clampList(next, split.getBoundingClientRect().width);
    listWidthRef.current = width;
    split.style.setProperty("--post-list", `${width}px`);
    setListWidth(width);
  }

  function onGripKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    const delta = event.key === "ArrowRight" ? 16 : event.key === "ArrowLeft" ? -16 : 0;
    if (!delta) return;
    event.preventDefault();
    setSplitWidth(listWidthRef.current + delta);
  }

  async function openLetter(uid: number) {
    setBusy(true);
    const result = await fetchPostMessage(folder, uid);
    setBusy(false);
    if (!result.ok) {
      toast(describePostFailure(result.error, result.details));
      return;
    }
    setDraft(null);
    setLetter(result.data.message);
    const current = letters.find((row) => row.uid === uid);
    if (current && !current.seen) setUnseen((count) => Math.max(0, count - 1));
    setLetters((rows) => rows.map((row) => (row.uid === uid ? { ...row, seen: true } : row)));
  }

  async function markLetter(row: PostSummary, seen: boolean) {
    setBusy(true);
    const result = await setPostMessageSeen(folder, row.uid, seen);
    setBusy(false);
    if (!result.ok) {
      toast(describePostFailure(result.error, result.details));
      return;
    }
    setLetters((rows) => rows.map((item) => (item.uid === row.uid ? { ...item, seen } : item)));
    if (row.seen !== seen) setUnseen((count) => Math.max(0, count + (seen ? -1 : 1)));
  }

  async function removeLetter(uid: number) {
    setBusy(true);
    const result = await deletePostMessage(folder, uid);
    setBusy(false);
    setArmedUid(null);
    if (!result.ok) {
      toast(describePostFailure(result.error, result.details));
      return;
    }
    toast("Entfernt.");
    if (letter?.uid === uid) setLetter(null);
    await loadLetters(folder);
  }

  function armRemove(uid: number) {
    setArmedUid(uid);
    setArmSeq((value) => value + 1);
  }

  function stopFolderScroll() {
    if (folderScroll.current != null) {
      cancelAnimationFrame(folderScroll.current);
      folderScroll.current = null;
    }
    dragY.current = null;
  }

  function trackFolderDrag(clientY: number) {
    if (!clientY) return;
    dragY.current = clientY;
    if (folderScroll.current != null) return;
    const tick = () => {
      const nav = foldersRef.current;
      const y = dragY.current;
      if (!nav || y == null) {
        folderScroll.current = null;
        return;
      }
      const box = nav.getBoundingClientRect();
      if (y < box.top + FOLDER_SCROLL_EDGE) nav.scrollTop -= FOLDER_SCROLL_STEP;
      else if (y > box.bottom - FOLDER_SCROLL_EDGE) nav.scrollTop += FOLDER_SCROLL_STEP;
      folderScroll.current = requestAnimationFrame(tick);
    };
    folderScroll.current = requestAnimationFrame(tick);
  }

  async function fileLetter(target: string, uid = letter?.uid) {
    if (!uid || !target || target === folder) return;
    setBusy(true);
    const result = await movePostMessage(folder, uid, target);
    setBusy(false);
    setDropPath("");
    dragUid.current = null;
    if (!result.ok) {
      toast(describePostFailure(result.error, result.details));
      return;
    }
    toast("Abgelegt.");
    if (letter?.uid === uid) setLetter(null);
    await loadLetters(folder);
  }

  async function submitFolder() {
    const name = folderName.trim();
    if (!name) return;
    setBusy(true);
    const result = await createPostFolder(name);
    setBusy(false);
    if (!result.ok) {
      toast(describePostFailure(result.error, result.details));
      return;
    }
    setFolders(result.data.folders);
    setFolderName("");
    setCreatingFolder(false);
    toast("Ordner angelegt.");
  }

  async function loadCompose() {
    const result = await fetchPostCompose();
    if (!result.ok) return;
    setTemplates(result.data.templates);
    setSignature(result.data.signature);
  }

  function startReply() {
    if (!letter) return;
    void loadCompose();
    setDraft({
      mode: "reply",
      to: letter.from,
      subject: /^re:/i.test(letter.subject.trim()) ? letter.subject : `Re: ${letter.subject}`,
      text: "",
    });
  }

  async function submit() {
    if (!draft) return;
    setBusy(true);
    const result = draft.mode === "reply" && letter
      ? await replyPostMessage(folder, letter.uid, draft.text)
      : await sendPostMessage({ to: draft.to, subject: draft.subject, text: draft.text });
    setBusy(false);
    if (!result.ok) {
      toast(describePostFailure(result.error, result.details));
      return;
    }
    toast(draft.mode === "reply" ? "Antwort gesendet." : "Gesendet.");
    setDraft(null);
    await loadLetters(folder);
  }

  const needle = query.trim().toLowerCase();
  const shown = letters.filter((row) => {
    if (!needle) return true;
    return [row.from, senderName(row.from), row.subject].some((value) => value.toLowerCase().includes(needle));
  });

  const systemFolders = folders.filter((item) => item.special);
  const customFolders = folders.filter((item) => !item.special);

  const actions = (
    <>
      <ActionButton
        action="add"
        label="Ordner anlegen"
        onClick={() => setCreatingFolder(true)}
        disabled={!loaded || Boolean(notice) || busy}
      />
      <ActionButton
        action="compose"
        label="Neue Mail"
        variant="dark"
        onClick={() => {
          void loadCompose();
          setDraft({ mode: "new", to: "", subject: "", text: "" });
        }}
        disabled={!folder || busy}
      />
    </>
  );

  const note = [
    "Das Postfach ist info@masulino.de. Briefe bleiben beim Anbieter.",
    nextBefore != null
      ? `Ältere Briefe laden am Ende der Liste. ${letters.length} von ${total}.`
      : loaded && !notice && total > 0
        ? "Dieser Ordner ist vollständig geladen."
        : "",
    unseen > 0 ? `${unseen} ungelesen.` : "",
  ].filter(Boolean).join(" ");

  const splitStyle = { "--post-list": `${listWidth}px` } as CSSProperties;
  const html = letter?.html ? (imagesOn ? showRemoteImages(letter.html) : letter.html) : "";
  const headFiles = letter ? filesInHead(letter) : [];

  const reading = draft ? (
    <form className="post-compose" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      {draft.mode === "new" ? (
        <label className="field-label">
          An
          <input value={draft.to} onChange={(event) => setDraft({ ...draft, to: event.target.value })} />
        </label>
      ) : (
        <p className="post-meta">An {draft.to}</p>
      )}
      {draft.mode === "new" ? (
        <label className="field-label">
          Betreff
          <input value={draft.subject} onChange={(event) => setDraft({ ...draft, subject: event.target.value })} />
        </label>
      ) : (
        <p className="post-subject">{draft.subject}</p>
      )}
      {templates.length > 0 ? (
        <GlideSelect
          options={[{ value: "", label: "Vorlage" }, ...templates.map((item) => ({ value: item.id, label: item.name }))]}
          value=""
          onChange={(next) => {
            const chosen = templates.find((item) => item.id === next);
            if (!chosen || !draft) return;
            setDraft({
              ...draft,
              subject: draft.mode === "new" ? chosen.subject : draft.subject,
              text: chosen.text,
            });
          }}
          showTags={false}
          variant="button"
          size="md"
          ariaLabel="Vorlage"
        />
      ) : null}
      <label className="field-label">
        Text
        <textarea rows={12} value={draft.text} onChange={(event) => setDraft({ ...draft, text: event.target.value })} />
      </label>
      {signature ? <p className="post-body">{signature}</p> : null}
      <div className="post-compose-actions">
        <ActionButton action="cancel" onClick={() => setDraft(null)} disabled={busy} />
        <ActionButton
          action={draft.mode === "reply" ? "reply" : "compose"}
          label={draft.mode === "reply" ? undefined : "Senden"}
          variant="dark"
          onClick={() => void submit()}
          disabled={busy}
        />
      </div>
    </form>
  ) : letter ? (
    <article className="post-letter">
      <header className="post-letter-head">
        <div className="post-letter-titles">
          <p className="post-meta">{letter.from}</p>
          <h3 className="post-subject">{letter.subject}</h3>
        </div>
        <time className="post-letter-when" dateTime={letter.date}>{stamp(letter.date)}</time>
        <div className="post-letter-actions">
          <ActionButton action="reply" onClick={startReply} disabled={busy} />
          <GlideSelect
            options={[
              { value: "", label: "Ablegen" },
              ...folders.filter((item) => item.path !== folder).map((item) => ({ value: item.path, label: item.name })),
            ]}
            value=""
            onChange={(next) => void fileLetter(next)}
            showTags={false}
            variant="button"
            size="md"
            ariaLabel="Ablegen"
          />
          {letter.hasRemoteImages && !imagesOn ? (
            <ActionButton action="showImages" onClick={() => setImagesOn(true)} disabled={busy} />
          ) : null}
        </div>
        {headFiles.length > 0 ? (
          <ul className="post-files">
            {headFiles.map((file) => {
              const href = postAttachmentHref(folder, letter.uid, file.index);
              return (
                <li key={file.index}>
                  {isImageFile(file) ? (
                    <a href={href} target="_blank" rel="noreferrer">
                      <img src={href} alt={file.filename} />
                    </a>
                  ) : (
                    <a href={href}>{file.filename}</a>
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}
      </header>
      <div className="post-letter-body">
        {html ? (
          <iframe
            className="post-letter-frame"
            title={letter.subject || "Brief"}
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
            srcDoc={letterDocument(html)}
          />
        ) : (
          <p className="post-body">
            {letter.text
              ? textParts(letter.text).map((part, index) => part.kind === "link" ? (
                <a key={index} href={part.value} target="_blank" rel="noreferrer">{part.value}</a>
              ) : (
                <span key={index}>{part.value}</span>
              ))
              : "Dieser Brief hat keinen Text."}
          </p>
        )}
      </div>
    </article>
  ) : (
    <div className="empty-state">
      <h3>Kein Brief geöffnet</h3>
      <p>Ein Brief in der Liste zeigt den Text.</p>
    </div>
  );

  return (
    <Block
      className="postfach"
      title="Postfach"
      count={loaded && !notice ? letters.length : undefined}
      actions={actions}
      note={note}
    >
      {!loaded ? (
        <div className="empty-state"><h3>Das Postfach wird geladen.</h3></div>
      ) : notice ? (
        <div className="empty-state">
          <Mail size={26} strokeWidth={1.8} />
          <h3>{notice}</h3>
          <p>Die Buchungsmails bleiben davon unberührt.</p>
        </div>
      ) : (
        <div className="post-desk">
          <nav
            className="post-folders"
            aria-label="Ordner"
            ref={foldersRef}
            onDragOver={(event) => {
              if (dragUid.current == null) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              trackFolderDrag(event.clientY);
            }}
          >
            <div className="post-folder-group">
              {systemFolders.map((item) => (
                <FolderButton
                  key={item.path}
                  item={item}
                  current={folder}
                  dropPath={dropPath}
                  onChoose={setFolder}
                  onDropLetter={(path) => void fileLetter(path, dragUid.current ?? undefined)}
                  onDragOverFolder={setDropPath}
                />
              ))}
            </div>
            <div className="post-folder-group">
              <p className="post-folder-title">Ordner</p>
              {customFolders.map((item) => (
                <FolderButton
                  key={item.path}
                  item={item}
                  current={folder}
                  dropPath={dropPath}
                  onChoose={setFolder}
                  onDropLetter={(path) => void fileLetter(path, dragUid.current ?? undefined)}
                  onDragOverFolder={setDropPath}
                />
              ))}
              {creatingFolder ? (
                <form
                  className="post-folder-create"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submitFolder();
                  }}
                >
                  <label className="field-label">
                    Name
                    <input
                      autoFocus
                      value={folderName}
                      onChange={(event) => setFolderName(event.target.value)}
                    />
                  </label>
                  <div className="post-compose-actions">
                    <ActionButton action="cancel" onClick={() => { setCreatingFolder(false); setFolderName(""); }} disabled={busy} />
                    <ActionButton action="save" variant="dark" onClick={() => void submitFolder()} disabled={busy || !folderName.trim()} />
                  </div>
                </form>
              ) : null}
            </div>
          </nav>
        <div className="post-split" ref={splitRef} style={splitStyle}>
          <div className="post-list">
            <div className="post-tools">
              <label className="table-search">
                <span className="sr-only">In der Liste suchen</span>
                <input
                  type="search"
                  value={query}
                  placeholder="Suchen"
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
            </div>
            {letters.length === 0 ? (
              <div className="empty-state"><h3>Dieser Ordner ist leer.</h3></div>
            ) : (
              <div className="post-tiles" ref={tilesRef} aria-label="Briefe">
                {shown.length === 0 ? (
                  <div className="empty-state"><h3>Kein Brief passt.</h3></div>
                ) : shown.map((row) => (
                  <div
                    key={row.uid}
                    className={row.seen ? "post-tile" : "post-tile post-unread"}
                    aria-current={letter?.uid === row.uid ? "true" : undefined}
                  >
                    <button
                      type="button"
                      className="post-tile-open"
                      draggable
                      aria-label={`${senderName(row.from)}, ${row.subject || "Ohne Betreff"}${row.seen ? "" : ", ungelesen"}`}
                      onClick={() => void openLetter(row.uid)}
                      onKeyDown={(event) => {
                        if (event.key !== "Delete" && event.key !== "Backspace") return;
                        event.preventDefault();
                        armRemove(row.uid);
                      }}
                      onDragStart={(event) => {
                        dragUid.current = row.uid;
                        event.dataTransfer.setData("text/plain", String(row.uid));
                        event.dataTransfer.effectAllowed = "move";
                        setLetterDragImage(event, row.from, row.subject);
                        trackFolderDrag(event.clientY);
                      }}
                      onDrag={(event) => {
                        trackFolderDrag(event.clientY);
                      }}
                      onDragEnd={() => {
                        dragUid.current = null;
                        setDropPath("");
                        stopFolderScroll();
                      }}
                    >
                      <span className="post-unread-dot" aria-hidden="true" />
                      <span className="post-mark" aria-hidden="true">{senderMark(row.from)}</span>
                      <span className="post-tile-copy">
                        <span className="post-tile-from">{senderName(row.from)}</span>
                        <span className="post-tile-subject">{row.subject || "Ohne Betreff"}</span>
                      </span>
                      <span className="post-tile-end">
                        {row.hasAttachment ? <Paperclip size={16} strokeWidth={1.8} aria-hidden="true" /> : null}
                        <time className="post-tile-when" dateTime={row.date}>{stamp(row.date)}</time>
                      </span>
                    </button>
                    <div className="post-tile-actions">
                      <RowAction
                        action="markRead"
                        rowName={row.subject || senderName(row.from)}
                        pressed={row.seen}
                        disabled={busy}
                        onClick={() => void markLetter(row, !row.seen)}
                      />
                      <RowAction
                        action="remove"
                        rowName={row.subject || senderName(row.from)}
                        disabled={busy}
                        armToken={armedUid === row.uid ? armSeq : undefined}
                        onClick={() => void removeLetter(row.uid)}
                      />
                    </div>
                  </div>
                ))}
                {nextBefore != null ? (
                  <div ref={sentinelRef} className="post-more">
                    {loadingMore ? "Ältere Briefe werden geladen." : ""}
                  </div>
                ) : null}
              </div>
            )}
          </div>
          <div
            className="post-grip"
            role="separator"
            aria-orientation="vertical"
            aria-label="Breite der Briefauswahl"
            aria-valuemin={MIN_LIST}
            aria-valuenow={Math.round(listWidth)}
            tabIndex={0}
            onPointerDown={onGripDown}
            onKeyDown={onGripKey}
          />
          <div className="post-read">{reading}</div>
        </div>
        </div>
      )}
    </Block>
  );
}
