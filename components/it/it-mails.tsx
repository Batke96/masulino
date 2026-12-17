"use client";

import { useEffect, useState } from "react";
import { Mail } from "lucide-react";
import {
  bookingMailExample,
  defaultMailRule,
  defaultMailRules,
  fillMailTemplate,
  type MailRule,
  type MailRuleKey,
} from "@masulino/contracts";
import { Block } from "@/components/ui/block";
import { ActionButton } from "@/components/ui/row-action";
import { Switch } from "@/components/ui/switch";
import { describeItFailure, fetchItMails, saveItMail } from "@/lib/workspace/it-client";

import "./it-mails.css";

const eventCopy: Record<MailRuleKey, string> = {
  confirmation: "Beim Annehmen einer Anfrage und beim Bestätigen einer Buchung.",
  reminder: "Vor dem Termin, zur gespeicherten Uhrzeit.",
  rejection: "Beim Ablehnen einer Anfrage. Ein erfasster Grund steht in der Mail.",
  cancellation: "Beim Entfernen einer bestätigten Buchung.",
};

function clock(minuteOfDay: number): string {
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function minuteOfClock(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

function whenLine(rule: MailRule): string {
  if (rule.key !== "reminder") return eventCopy[rule.key];
  const days = rule.scheduleDaysBefore ?? 1;
  const time = clock(rule.scheduleMinuteOfDay ?? 9 * 60);
  if (days === 0) return `Am Tag des Termins um ${time} Uhr.`;
  if (days === 1) return `Am Vortag um ${time} Uhr.`;
  return `${days} Tage vorher um ${time} Uhr.`;
}

function sameRule(left: MailRule, right: MailRule): boolean {
  return (
    left.enabled === right.enabled &&
    left.subject === right.subject &&
    left.text === right.text &&
    left.scheduleDaysBefore === right.scheduleDaysBefore &&
    left.scheduleMinuteOfDay === right.scheduleMinuteOfDay
  );
}

export function ItMails() {
  const [rules, setRules] = useState<MailRule[]>(defaultMailRules());
  const [selected, setSelected] = useState<MailRuleKey>("confirmation");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("Die Regeln werden geladen.");
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState<MailRule | null>(null);
  const current = rules.find((rule) => rule.key === selected) ?? defaultMailRule(selected);
  const shown = editing && editDraft ? editDraft : current;
  const builtin = defaultMailRule(selected);
  const changed = !sameRule(current, builtin);
  const preview = fillMailTemplate(
    { subject: shown.subject, text: shown.text },
    { ...bookingMailExample, kind: selected },
  );

  useEffect(() => {
    let active = true;
    void fetchItMails().then((result) => {
      if (!active) return;
      if (!result.ok) {
        setNotice(describeItFailure(result.error, result.details));
        return;
      }
      setRules(result.data.rules);
      setLoaded(true);
      setNotice("");
    });
    return () => {
      active = false;
    };
  }, []);

  function choose(key: MailRuleKey) {
    if (key === selected) return;
    setSelected(key);
    setEditing(false);
    setEditDraft(null);
  }

  function beginEdit() {
    setEditDraft({ ...current });
    setEditing(true);
  }

  function update(patch: Partial<MailRule>) {
    setEditDraft((draft) => (draft ? { ...draft, ...patch } : draft));
  }

  function cancelEdit() {
    setEditing(false);
    setEditDraft(null);
  }

  function enabledOf(rule: MailRule): boolean {
    if (editing && editDraft?.key === rule.key) return editDraft.enabled;
    return rule.enabled;
  }

  function toggle(rule: MailRule, enabled: boolean) {
    if (editing && editDraft?.key === rule.key) {
      update({ enabled });
      return;
    }
    void persist({ ...rule, enabled }, true);
  }

  async function persist(next: MailRule, keepEditing = false) {
    if (!loaded || busy) return;
    const subject = next.subject.trim();
    const text = next.text.trim();
    if (!subject || !text) {
      setNotice("Betreff und Text brauchen einen Inhalt.");
      return;
    }
    setBusy(true);
    setNotice("");
    const result = await saveItMail({
      key: next.key,
      enabled: next.enabled,
      subject,
      text,
      scheduleDaysBefore: next.key === "reminder" ? next.scheduleDaysBefore : null,
      scheduleMinuteOfDay: next.key === "reminder" ? next.scheduleMinuteOfDay : null,
    });
    setBusy(false);
    if (!result.ok) {
      setNotice(describeItFailure(result.error, result.details));
      return;
    }
    setRules((items) => items.map((item) => (item.key === result.data.rule.key ? result.data.rule : item)));
    if (!keepEditing) {
      setEditing(false);
      setEditDraft(null);
    }
    setNotice("Gespeichert. Der Versand nutzt diese Vorlage.");
  }

  return (
    <div className="mail-desk">
      <Block
        className="mail-bookings"
        title="Buchungen"
        count={rules.length}
        actions={
          editing ? (
            <>
              <ActionButton action="cancel" onClick={cancelEdit} disabled={busy} />
              <ActionButton action="save" variant="dark" onClick={() => editDraft && void persist(editDraft)} disabled={busy} />
            </>
          ) : (
            <>
              {changed ? (
                <ActionButton action="reset" onClick={() => void persist(builtin)} disabled={!loaded || busy} />
              ) : null}
              <ActionButton action="edit" onClick={beginEdit} disabled={!loaded || busy} />
            </>
          )
        }
        note={
          loaded
            ? "Platzhalter {Name}, {Buchung}, {Paket}, {Termin}, {Datum} und {Grund}. Die Vorschau setzt Anna Beispiel, Deluxe, 09.12.2026, 14:30 Uhr ein. Der Versand nutzt die gespeicherte Vorlage."
            : notice || "Die Regeln werden geladen."
        }
      >
        <div className="mail-board">
          <section className="mail-column" aria-labelledby="mail-versand">
            <h3 id="mail-versand" className="mail-column-title">Versand</h3>
            <ul className="mail-switches">
              {rules.map((rule) => (
                <li key={rule.key} className="mail-switch-cell">
                  <Switch
                    checked={enabledOf(rule)}
                    disabled={!loaded || busy}
                    onCheckedChange={(enabled) => toggle(rule, enabled)}
                    aria-label={`${rule.label} versenden`}
                  />
                </li>
              ))}
            </ul>
          </section>
          <section className="mail-column" aria-labelledby="mail-vorlage">
            <h3 id="mail-vorlage" className="mail-column-title">Vorlage</h3>
            <ul
              className="mail-list"
              role="listbox"
              aria-label="Buchungsmails"
              aria-activedescendant={`mail-${selected}`}
              onKeyDown={(event) => {
                const index = rules.findIndex((rule) => rule.key === selected);
                if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                event.preventDefault();
                const next = rules[index + (event.key === "ArrowDown" ? 1 : -1)];
                if (next) choose(next.key);
              }}
            >
              {rules.map((rule) => {
                const active = selected === rule.key;
                return (
                  <li key={rule.key}>
                    <button
                      id={`mail-${rule.key}`}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => choose(rule.key)}
                    >
                      <strong>{rule.label}</strong>
                      <span>{whenLine(rule)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
          <section className="mail-stage" aria-labelledby="mail-vorschau">
            <h3 id="mail-vorschau" className="mail-column-title">{editing ? "Bearbeitung" : "Vorschau"}</h3>
            <div className="mail-stage-body">
            {editing && editDraft ? (
              <form
                className="mail-editor"
                onSubmit={(event) => {
                  event.preventDefault();
                  void persist(editDraft);
                }}
              >
                {editDraft.key === "reminder" ? (
                  <div className="mail-schedule">
                    <label className="field-label">
                      Tage vorher
                      <input
                        type="number"
                        min={0}
                        max={14}
                        value={editDraft.scheduleDaysBefore ?? 1}
                        onChange={(event) => update({ scheduleDaysBefore: Number(event.target.value) })}
                      />
                    </label>
                    <label className="field-label">
                      Uhrzeit
                      <input
                        type="time"
                        value={clock(editDraft.scheduleMinuteOfDay ?? 9 * 60)}
                        onChange={(event) => {
                          const minute = minuteOfClock(event.target.value);
                          if (minute !== null) update({ scheduleMinuteOfDay: minute });
                        }}
                      />
                    </label>
                  </div>
                ) : null}
                <label className="field-label">
                  Betreff
                  <input autoFocus value={editDraft.subject} onChange={(event) => update({ subject: event.target.value })} />
                </label>
                <label className="field-label">
                  Text
                  <textarea rows={12} value={editDraft.text} onChange={(event) => update({ text: event.target.value })} />
                </label>
                {notice ? <p className="fine-print">{notice}</p> : null}
              </form>
            ) : (
              <div className="mail-view">
                <p className="mail-template-subject">{preview.subject}</p>
                <p className="mail-template-body">{preview.text}</p>
                {notice ? <p className="fine-print">{notice}</p> : null}
              </div>
            )}
            </div>
          </section>
        </div>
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
