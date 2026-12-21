"use client";

import { useEffect, useState } from "react";
import { Block } from "@/components/ui/block";
import { ActionButton } from "@/components/ui/row-action";
import {
  describePostFailure,
  fetchPostCompose,
  removePostTemplate,
  savePostSignature,
  savePostTemplate,
  type PostTemplate,
} from "@/lib/workspace/post-client";

type TemplateDraft = { id?: string; name: string; subject: string; text: string };

export function PostComposeDesk() {
  const [signature, setSignature] = useState("");
  const [templates, setTemplates] = useState<PostTemplate[]>([]);
  const [selected, setSelected] = useState("");
  const [editingSignature, setEditingSignature] = useState(false);
  const [signatureDraft, setSignatureDraft] = useState("");
  const [templateDraft, setTemplateDraft] = useState<TemplateDraft | null>(null);
  const [notice, setNotice] = useState("Signatur und Vorlagen werden geladen.");
  const [busy, setBusy] = useState(false);
  const current = templates.find((item) => item.id === selected) ?? null;

  useEffect(() => {
    let active = true;
    void fetchPostCompose().then((result) => {
      if (!active) return;
      if (!result.ok) {
        setNotice(describePostFailure(result.error, result.details));
        return;
      }
      setSignature(result.data.signature);
      setTemplates(result.data.templates);
      setSelected(result.data.templates[0]?.id ?? "");
      setNotice("");
    });
    return () => {
      active = false;
    };
  }, []);

  async function persistSignature() {
    setBusy(true);
    const result = await savePostSignature(signatureDraft);
    setBusy(false);
    if (!result.ok) {
      setNotice(describePostFailure(result.error, result.details));
      return;
    }
    setSignature(result.data.signature);
    setEditingSignature(false);
    setNotice("Signatur gespeichert.");
  }

  async function persistTemplate() {
    if (!templateDraft) return;
    setBusy(true);
    const result = await savePostTemplate(templateDraft);
    setBusy(false);
    if (!result.ok) {
      setNotice(describePostFailure(result.error, result.details));
      return;
    }
    setTemplates((items) => {
      const next = items.filter((item) => item.id !== result.data.template.id);
      return [...next, result.data.template].sort((left, right) => left.name.localeCompare(right.name, "de"));
    });
    setSelected(result.data.template.id);
    setTemplateDraft(null);
    setNotice("Vorlage gespeichert.");
  }

  async function removeCurrent() {
    if (!current) return;
    setBusy(true);
    const result = await removePostTemplate(current.id);
    setBusy(false);
    if (!result.ok) {
      setNotice(describePostFailure(result.error, result.details));
      return;
    }
    setTemplates((items) => items.filter((item) => item.id !== current.id));
    setSelected("");
    setNotice("Vorlage entfernt.");
  }

  return (
    <>
      <Block
        title="Signatur"
        actions={
          editingSignature ? (
            <>
              <ActionButton action="cancel" onClick={() => setEditingSignature(false)} disabled={busy} />
              <ActionButton action="save" variant="dark" onClick={() => void persistSignature()} disabled={busy} />
            </>
          ) : (
            <ActionButton
              action="edit"
              onClick={() => {
                setSignatureDraft(signature);
                setEditingSignature(true);
              }}
              disabled={busy}
            />
          )
        }
        note="Die Signatur hängt an neuen Mails und Antworten im Postfach."
      >
        {editingSignature ? (
          <label className="field-label">
            Text
            <textarea rows={6} value={signatureDraft} onChange={(event) => setSignatureDraft(event.target.value)} />
          </label>
        ) : (
          <p className="post-body">{signature || "Noch keine Signatur."}</p>
        )}
      </Block>
      <Block
        title="Vorlagen"
        count={templates.length}
        actions={
          templateDraft ? (
            <>
              <ActionButton action="cancel" onClick={() => setTemplateDraft(null)} disabled={busy} />
              <ActionButton action="save" variant="dark" onClick={() => void persistTemplate()} disabled={busy} />
            </>
          ) : (
            <>
              {current ? <ActionButton action="remove" onClick={() => void removeCurrent()} disabled={busy} /> : null}
              <ActionButton
                action="add"
                label="Vorlage"
                variant="dark"
                onClick={() => setTemplateDraft({ name: "", subject: "", text: "" })}
                disabled={busy}
              />
            </>
          )
        }
        note={notice || "Vorlagen setzt das Schreiben im Postfach ein."}
      >
        {templateDraft ? (
          <form
            className="post-compose"
            onSubmit={(event) => {
              event.preventDefault();
              void persistTemplate();
            }}
          >
            <label className="field-label">
              Name
              <input value={templateDraft.name} onChange={(event) => setTemplateDraft({ ...templateDraft, name: event.target.value })} />
            </label>
            <label className="field-label">
              Betreff
              <input value={templateDraft.subject} onChange={(event) => setTemplateDraft({ ...templateDraft, subject: event.target.value })} />
            </label>
            <label className="field-label">
              Text
              <textarea rows={8} value={templateDraft.text} onChange={(event) => setTemplateDraft({ ...templateDraft, text: event.target.value })} />
            </label>
          </form>
        ) : templates.length === 0 ? (
          <div className="empty-state">
            <h3>Noch keine Vorlage</h3>
            <p>Eine Vorlage setzt Betreff und Text beim Schreiben.</p>
          </div>
        ) : (
          <div className="post-template-board">
            <ul className="post-template-list">
              {templates.map((item) => (
                <li key={item.id}>
                  <button type="button" aria-current={item.id === selected ? "true" : undefined} onClick={() => setSelected(item.id)}>
                    {item.name}
                  </button>
                </li>
              ))}
            </ul>
            {current ? (
              <div>
                <p className="post-subject">{current.subject}</p>
                <p className="post-body">{current.text}</p>
                <ActionButton
                  action="edit"
                  onClick={() => setTemplateDraft({ id: current.id, name: current.name, subject: current.subject, text: current.text })}
                  disabled={busy}
                />
              </div>
            ) : null}
          </div>
        )}
      </Block>
    </>
  );
}
