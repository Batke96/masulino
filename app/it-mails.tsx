"use client";

import { useEffect, useState } from "react";
import { Mail } from "lucide-react";
import {
  bookingMailExample,
  bookingMailTemplates,
  fillMailTemplate,
  type MailDraft,
  type ReservationMailPayload,
} from "@masulino/contracts";
import { Block } from "@/components/ui/block";
import { ActionButton } from "@/components/ui/row-action";

import "./it-mails.css";

const storageKey = "masulino.booking-mail-templates";

const templates: Array<{ kind: ReservationMailPayload["kind"]; label: string; when: string }> = [
  {
    kind: "confirmation",
    label: "Annahme",
    when: "Beim Annehmen einer Anfrage und beim Bestätigen einer Buchung.",
  },
  {
    kind: "reminder",
    label: "Erinnerung",
    when: "Am Vortag um 09:00 Uhr.",
  },
  {
    kind: "rejection",
    label: "Ablehnung",
    when: "Beim Ablehnen einer Anfrage. Ein erfasster Grund steht in der Mail.",
  },
  {
    kind: "cancellation",
    label: "Stornierung",
    when: "Beim Entfernen einer bestätigten Buchung.",
  },
];

function isDraft(value: unknown): value is MailDraft {
  if (!value || typeof value !== "object") return false;
  const draft = value as Partial<MailDraft>;
  return typeof draft.subject === "string" && typeof draft.text === "string";
}

function readDrafts(): Record<ReservationMailPayload["kind"], MailDraft> {
  const drafts = { ...bookingMailTemplates };
  if (typeof window === "undefined") return drafts;
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) ?? "null") as Partial<Record<ReservationMailPayload["kind"], unknown>> | null;
    if (!parsed) return drafts;
    for (const template of templates) {
      const stored = parsed[template.kind];
      if (isDraft(stored)) drafts[template.kind] = { subject: stored.subject, text: stored.text };
    }
  } catch {
    return drafts;
  }
  return drafts;
}

export function ItMails() {
  const [selected, setSelected] = useState<ReservationMailPayload["kind"]>("confirmation");
  const [drafts, setDrafts] = useState(bookingMailTemplates);
  const current = drafts[selected];
  const builtin = bookingMailTemplates[selected];
  const changed = current.subject !== builtin.subject || current.text !== builtin.text;
  const preview = fillMailTemplate(current, { ...bookingMailExample, kind: selected });

  useEffect(() => {
    setDrafts(readDrafts());
  }, []);

  function write(next: Record<ReservationMailPayload["kind"], MailDraft>) {
    setDrafts(next);
    localStorage.setItem(storageKey, JSON.stringify(next));
  }

  function update(patch: Partial<MailDraft>) {
    write({ ...drafts, [selected]: { ...current, ...patch } });
  }

  function reset() {
    write({ ...drafts, [selected]: { ...builtin } });
  }

  return (
    <div className="mail-desk">
      <Block
        className="mail-bookings"
        title="Buchungen"
        count={templates.length}
        columns={2}
        actions={changed ? <ActionButton action="reset" onClick={reset} /> : null}
        note="Platzhalter {Name}, {Buchung}, {Paket}, {Termin}, {Datum}, {Grund} und {Hinweis}. Die Vorschau setzt Anna Beispiel, Deluxe, 09.12.2026, 14:30 Uhr ein. Änderungen bleiben in diesem Browser. Der Versand nutzt die eingebaute Vorlage."
      >
        <ul
          className="mail-list"
          role="listbox"
          aria-label="Buchungsmails"
          aria-activedescendant={`mail-${selected}`}
          onKeyDown={(event) => {
            const index = templates.findIndex((template) => template.kind === selected);
            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
            event.preventDefault();
            const next = templates[index + (event.key === "ArrowDown" ? 1 : -1)];
            if (next) setSelected(next.kind);
          }}
        >
          {templates.map((template) => {
            const active = selected === template.kind;
            return (
              <li key={template.kind}>
                <button
                  id={`mail-${template.kind}`}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => setSelected(template.kind)}
                >
                  <strong>{template.label}</strong>
                  <span>{template.when}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <form className="mail-editor" onSubmit={(event) => event.preventDefault()}>
          <label className="field-label">
            Betreff
            <input value={current.subject} onChange={(event) => update({ subject: event.target.value })} />
          </label>
          <label className="field-label">
            Text
            <textarea rows={12} value={current.text} onChange={(event) => update({ text: event.target.value })} />
          </label>
          <div className="mail-preview">
            <p className="fine-print">Vorschau</p>
            <p className="mail-template-subject">{preview.subject}</p>
            <p className="mail-template-body">{preview.text}</p>
          </div>
        </form>
      </Block>
      <Block title="Werbemails" note="Es wird nichts versendet.">
        <div className="empty-state">
          <Mail size={26} strokeWidth={1.8} />
          <h3>Noch keine Werbemail</h3>
          <p>Vorlagen für Aktionen stehen hier, sobald ein Versand angebunden ist.</p>
        </div>
      </Block>
    </div>
  );
}
