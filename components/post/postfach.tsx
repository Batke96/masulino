"use client";

import { useEffect, useState } from "react";
import { Mail } from "lucide-react";
import { DataTable, type DataColumn } from "@/components/data-table";
import { Block } from "@/components/ui/block";
import { GlideSelect } from "@/components/ui/glide-select";
import { ActionButton, RowAction } from "@/components/ui/row-action";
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

function stamp(value: string): string {
  if (!value) return "";
  return new Date(value).toLocaleString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const columns: DataColumn<PostSummary>[] = [
  {
    id: "from",
    label: "Von",
    kind: "text",
    raw: (row) => row.from,
    text: (row) => row.from,
    render: (row) => <span className={row.seen ? undefined : "post-unread"}>{row.from || "Unbekannt"}</span>,
  },
  {
    id: "subject",
    label: "Betreff",
    kind: "text",
    raw: (row) => row.subject,
    text: (row) => row.subject,
    render: (row) => <span className={row.seen ? undefined : "post-unread"}>{row.subject}</span>,
  },
  {
    id: "date",
    label: "Datum",
    kind: "text",
    raw: (row) => row.date,
    text: (row) => stamp(row.date),
  },
];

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
  }, []);

  useEffect(() => {
    if (!folder) return;
    setLetter(null);
    setDraft(null);
    void loadLetters(folder);
  }, [folder]);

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

  return (
    <Block
      className="postfach"
      title="Postfach"
      count={loaded && !notice ? letters.length : undefined}
      controls={folderFilter}
      actions={actions}
      columns={loaded && !notice ? 2 : 1}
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
        <DataTable
          rows={letters}
          columns={columns}
          rowKey={(row) => String(row.uid)}
          rank={(row) => (row.seen ? 1 : 0)}
          initialSort={{ id: "date", direction: "desc" }}
          actions={(row) => <RowAction action="open" rowName={row.subject} onClick={() => void openLetter(row.uid)} />}
          empty={<div className="empty-state"><h3>Dieser Ordner ist leer.</h3></div>}
        />
      )}
      {loaded && !notice && draft ? (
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
      ) : loaded && !notice && letter ? (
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
      ) : loaded && !notice ? (
        <div className="empty-state">
          <h3>Kein Brief geöffnet</h3>
          <p>Öffnen zeigt den Text. HTML wird nicht dargestellt.</p>
        </div>
      ) : null}
    </Block>
  );
}
