"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Mail } from "lucide-react";
import { Block } from "@/components/ui/block";
import { GlideSelect } from "@/components/ui/glide-select";
import { ActionButton } from "@/components/ui/row-action";
import { toast } from "sonner";
import {
  describePostFailure,
  fetchPostFolders,
  fetchPostMessage,
  fetchPostMessages,
  movePostMessage,
  postAttachmentHref,
  replyPostMessage,
  sendPostMessage,
  type PostFolder,
  type PostLetter,
  type PostSummary,
} from "@/lib/workspace/post-client";

import "./post.css";

type Draft = { mode: "new" | "reply"; to: string; subject: string; text: string };

const LIST_START = 352;
const MIN_LIST = 240;
const MIN_READ = 280;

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

function clampList(width: number, total: number): number {
  const min = Math.min(MIN_LIST, Math.max(160, total * 0.34));
  const max = Math.max(min, total - MIN_READ);
  return Math.min(Math.max(width, min), max);
}

export function Postfach() {
  const [folders, setFolders] = useState<PostFolder[]>([]);
  const [folder, setFolder] = useState("");
  const [letters, setLetters] = useState<PostSummary[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [letter, setLetter] = useState<PostLetter | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [listWidth, setListWidth] = useState(LIST_START);
  const splitRef = useRef<HTMLDivElement>(null);
  const listWidthRef = useRef(LIST_START);
  const stopDrag = useRef<(() => void) | null>(null);

  async function loadFolders() {
    const result = await fetchPostFolders();
    setLoaded(true);
    if (!result.ok) {
      setNotice(describePostFailure(result.error, result.details));
      return;
    }
    setFolders(result.data.folders);
    const inbox = result.data.folders.find((item) => item.special === "inbox")
      ?? result.data.folders.find((item) => item.path.toUpperCase() === "INBOX")
      ?? result.data.folders[0];
    if (inbox) setFolder(inbox.path);
    else setNotice("Das Postfach hat keine Ordner.");
  }

  async function loadLetters(path: string) {
    const result = await fetchPostMessages(path);
    if (!result.ok) {
      setNotice(describePostFailure(result.error, result.details));
      setLetters([]);
      return;
    }
    setNotice("");
    setLetters(result.data.messages);
    setTruncated(result.data.truncated);
  }

  useEffect(() => {
    void loadFolders();
    return () => stopDrag.current?.();
  }, []);

  useEffect(() => {
    if (!folder) return;
    setLetter(null);
    setDraft(null);
    setQuery("");
    void loadLetters(folder);
  }, [folder]);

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
    setLetters((rows) => rows.map((row) => (row.uid === uid ? { ...row, seen: true } : row)));
  }

  async function fileLetter(target: string) {
    if (!letter || !target || target === folder) return;
    setBusy(true);
    const result = await movePostMessage(folder, letter.uid, target);
    setBusy(false);
    if (!result.ok) {
      toast(describePostFailure(result.error, result.details));
      return;
    }
    toast("Abgelegt.");
    setLetter(null);
    await loadLetters(folder);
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
  const shown = needle
    ? letters.filter((row) => [row.from, senderName(row.from), row.subject].some((value) => value.toLowerCase().includes(needle)))
    : letters;

  const folderFilter = folders.length > 0 ? (
    <GlideSelect
      options={folders.map((item) => ({ value: item.path, label: item.name }))}
      value={folder}
      onChange={setFolder}
      showTags={false}
      variant="button"
      size="md"
      ariaLabel="Ordner"
    />
  ) : null;

  const actions = draft ? (
    <>
      <ActionButton action="cancel" onClick={() => setDraft(null)} disabled={busy} />
      <ActionButton action={draft.mode === "reply" ? "reply" : "compose"} variant="dark" onClick={() => void submit()} disabled={busy} />
    </>
  ) : (
    <>
      <ActionButton
        action="compose"
        variant="dark"
        onClick={() => setDraft({ mode: "new", to: "", subject: "", text: "" })}
        disabled={!folder || busy}
      />
      <ActionButton
        action="reply"
        onClick={() => letter && setDraft({
          mode: "reply",
          to: letter.from,
          subject: /^re:/i.test(letter.subject.trim()) ? letter.subject : `Re: ${letter.subject}`,
          text: "",
        })}
        disabled={!letter || busy}
      />
    </>
  );

  const note = [
    "Das Postfach ist info@masulino.de. Briefe bleiben beim Anbieter.",
    truncated ? "Es werden 100 Briefe gezeigt. Ungelesene stehen zuerst." : "",
  ].filter(Boolean).join(" ");

  const splitStyle = { "--post-list": `${listWidth}px` } as CSSProperties;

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
      <label className="field-label">
        Text
        <textarea rows={12} value={draft.text} onChange={(event) => setDraft({ ...draft, text: event.target.value })} />
      </label>
    </form>
  ) : letter ? (
    <article className="post-letter">
      <p className="post-meta">{letter.from}</p>
      <h3 className="post-subject">{letter.subject}</h3>
      <p className="post-meta">{stamp(letter.date)}</p>
      <p className="post-body">{letter.text || "Dieser Brief hat keinen Text."}</p>
      {letter.attachments.length > 0 ? (
        <ul className="post-files">
          {letter.attachments.map((file) => (
            <li key={file.index}>
              <a href={postAttachmentHref(folder, letter.uid, file.index)}>{file.filename}</a>
            </li>
          ))}
        </ul>
      ) : null}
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
    </article>
  ) : (
    <div className="empty-state">
      <h3>Kein Brief geöffnet</h3>
      <p>Ein Brief in der Liste zeigt den Text. HTML wird nicht dargestellt.</p>
    </div>
  );

  return (
    <Block
      className="postfach"
      title="Postfach"
      count={loaded && !notice ? letters.length : undefined}
      controls={folderFilter}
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
        <div className="post-split" ref={splitRef} style={splitStyle}>
          <div className="post-list">
            <label className="table-search">
              <span className="sr-only">In der Liste suchen</span>
              <input
                type="search"
                value={query}
                placeholder="Suchen"
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            {letters.length === 0 ? (
              <div className="empty-state"><h3>Dieser Ordner ist leer.</h3></div>
            ) : shown.length === 0 ? (
              <div className="empty-state"><h3>Kein Brief passt.</h3></div>
            ) : (
              <div className="post-tiles" aria-label="Briefe">
                {shown.map((row) => (
                  <button
                    key={row.uid}
                    type="button"
                    aria-current={letter?.uid === row.uid ? "true" : undefined}
                    className={row.seen ? "post-tile" : "post-tile post-unread"}
                    onClick={() => void openLetter(row.uid)}
                  >
                    <span className="post-mark" aria-hidden="true">{senderMark(row.from)}</span>
                    <span className="post-tile-copy">
                      <span className="post-tile-from">{senderName(row.from)}</span>
                      <span className="post-tile-subject">{row.subject || "Ohne Betreff"}</span>
                    </span>
                    <time className="post-tile-when" dateTime={row.date}>{stamp(row.date)}</time>
                  </button>
                ))}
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
      )}
    </Block>
  );
}
