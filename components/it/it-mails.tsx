"use client";

import { useEffect, useState } from "react";
import { Info } from "lucide-react";
import {
  bookingMailExampleFor,
  defaultMailRule,
  defaultMailRules,
  fillMailTemplate,
  isSystemMailRule,
  mailEventCatalog,
  mailRuleEvents,
  placeholdersForEvent,
  type MailPlaceholder,
  type MailRule,
  type MailRuleEvent,
} from "@masulino/contracts";
import { Block } from "@/components/ui/block";
import { GlideSelect } from "@/components/ui/glide-select";
import { ActionButton } from "@/components/ui/row-action";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  createItMail,
  describeItFailure,
  fetchItMailPreview,
  fetchItMails,
  removeItMail,
  saveItMail,
} from "@/lib/workspace/it-client";

import "./it-mails.css";

type CreateDraft = {
  label: string;
  event: MailRuleEvent;
  enabled: boolean;
  subject: string;
  text: string;
  scheduleDaysBefore: number | null;
  scheduleMinuteOfDay: number | null;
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
  if (rule.event !== "reservation.reminder") return mailEventCatalog[rule.event].when;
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

function emptyCreate(): CreateDraft {
  return {
    label: "",
    event: "website_request.received",
    enabled: false,
    subject: "",
    text: "",
    scheduleDaysBefore: null,
    scheduleMinuteOfDay: null,
  };
}

function MailPlaceholders({
  tokens,
  onInsert,
}: {
  tokens: MailPlaceholder[];
  onInsert: (token: MailPlaceholder) => void;
}) {
  return (
    <div className="mail-placeholder-field">
      <div className="mail-placeholder-head">
        <span>Platzhalter</span>
        <TooltipProvider delayDuration={400}>
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" className="mail-placeholder-info" aria-label="Platzhalter verwenden">
                <Info size={16} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={8} className="mail-placeholder-help">
              Ein Klick setzt den Platzhalter in Betreff oder Text. Beim Versand ersetzt das System ihn durch die Daten der Buchung.
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>
      <div className="mail-placeholders" aria-label="Platzhalter">
        {tokens.map((token) => (
          <button key={token} type="button" onClick={() => onInsert(token)}>
            {token}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ItMails() {
  const [rules, setRules] = useState<MailRule[]>(defaultMailRules());
  const [selected, setSelected] = useState("confirmation_comfort");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("Die Regeln werden geladen.");
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState<MailRule | null>(null);
  const [creating, setCreating] = useState(false);
  const [createDraft, setCreateDraft] = useState<CreateDraft>(emptyCreate);
  const [focusField, setFocusField] = useState<"subject" | "text">("text");
  const [htmlPreview, setHtmlPreview] = useState("");
  const current = rules.find((rule) => rule.key === selected) ?? rules[0] ?? defaultMailRule("confirmation_comfort");
  const shown = editing && editDraft ? editDraft : current;
  const builtin = isSystemMailRule(current.key) ? defaultMailRule(current.key) : current;
  const changed = isSystemMailRule(current.key) && !sameRule(current, builtin);
  const previewEvent = creating ? createDraft.event : shown.event;
  const preview = fillMailTemplate(
    creating ? { subject: createDraft.subject, text: createDraft.text } : { subject: shown.subject, text: shown.text },
    {
      ...bookingMailExampleFor(creating ? "custom" : shown.key),
      kind: creating ? "custom" : shown.key,
    },
  );
  const placeholders = placeholdersForEvent(previewEvent);

  useEffect(() => {
    let active = true;
    void fetchItMails().then((result) => {
      if (!active) return;
      if (!result.ok) {
        setNotice(describeItFailure(result.error, result.details));
        return;
      }
      setRules(result.data.rules);
      setSelected(result.data.rules[0]?.key ?? "confirmation_comfort");
      setLoaded(true);
      setNotice("");
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const key = creating ? "" : selected;
    if (!key) {
      setHtmlPreview("");
      return;
    }
    void fetchItMailPreview(key).then((result) => {
      if (!active) return;
      setHtmlPreview(result.ok ? result.data.html ?? "" : "");
    });
    return () => {
      active = false;
    };
  }, [creating, selected]);

  function choose(key: string) {
    if (key === selected) return;
    setSelected(key);
    setEditing(false);
    setEditDraft(null);
    setCreating(false);
  }

  function beginEdit() {
    setEditDraft({ ...current });
    setEditing(true);
    setCreating(false);
  }

  function beginCreate() {
    setCreateDraft(emptyCreate());
    setCreating(true);
    setEditing(false);
    setEditDraft(null);
  }

  function update(patch: Partial<MailRule>) {
    setEditDraft((draft) => (draft ? { ...draft, ...patch } : draft));
  }

  function cancelEdit() {
    setEditing(false);
    setEditDraft(null);
    setCreating(false);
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

  function insertPlaceholder(token: MailPlaceholder) {
    if (creating) {
      setCreateDraft((draft) => ({
        ...draft,
        [focusField]: `${draft[focusField]}${token}`,
      }));
      return;
    }
    if (!editDraft) return;
    update({ [focusField]: `${editDraft[focusField]}${token}` });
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
    const reminder = next.event === "reservation.reminder";
    const result = await saveItMail({
      key: next.key,
      enabled: next.enabled,
      subject,
      text,
      scheduleDaysBefore: reminder ? next.scheduleDaysBefore : null,
      scheduleMinuteOfDay: reminder ? next.scheduleMinuteOfDay : null,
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

  async function persistCreate() {
    if (!loaded || busy) return;
    const subject = createDraft.subject.trim();
    const text = createDraft.text.trim();
    const label = createDraft.label.trim();
    if (!label || !subject || !text) {
      setNotice("Name, Betreff und Text brauchen einen Inhalt.");
      return;
    }
    setBusy(true);
    setNotice("");
    const reminder = createDraft.event === "reservation.reminder";
    const result = await createItMail({
      label,
      event: createDraft.event,
      enabled: createDraft.enabled,
      subject,
      text,
      scheduleDaysBefore: reminder ? (createDraft.scheduleDaysBefore ?? 1) : null,
      scheduleMinuteOfDay: reminder ? (createDraft.scheduleMinuteOfDay ?? 9 * 60) : null,
    });
    setBusy(false);
    if (!result.ok) {
      setNotice(describeItFailure(result.error, result.details));
      return;
    }
    setRules((items) => [...items, result.data.rule]);
    setSelected(result.data.rule.key);
    setCreating(false);
    setNotice("Gespeichert. Der Versand nutzt diese Vorlage.");
  }

  async function removeCurrent() {
    if (!loaded || busy || current.system) return;
    setBusy(true);
    const result = await removeItMail(current.key);
    setBusy(false);
    if (!result.ok) {
      setNotice(describeItFailure(result.error, result.details));
      return;
    }
    const next = rules.filter((item) => item.key !== current.key);
    setRules(next);
    setSelected(next[0]?.key ?? "confirmation_comfort");
    setNotice("Regel entfernt.");
  }

  const writing = editing || creating;

  return (
    <div className="mail-desk">
      <Block
        className="mail-bookings"
        title="Buchungen"
        count={rules.length}
        actions={
          writing ? (
            <>
              <ActionButton action="cancel" onClick={cancelEdit} disabled={busy} />
              <ActionButton
                action="save"
                variant="dark"
                onClick={() => (creating ? void persistCreate() : editDraft && void persist(editDraft))}
                disabled={busy}
              />
            </>
          ) : (
            <>
              <ActionButton action="add" label="Regel" onClick={beginCreate} disabled={!loaded || busy} />
              <ActionButton action="edit" variant="dark" onClick={beginEdit} disabled={!loaded || busy} />
            </>
          )
        }
        note={
          loaded
            ? "Die Vorschau setzt Beispieldaten zum gewählten Paket ein. Der Versand nutzt die gespeicherte Vorlage."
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
                    disabled={!loaded || busy || creating}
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
            <h3 id="mail-vorschau" className="mail-column-title">{writing ? "Bearbeitung" : "Vorschau"}</h3>
            <div className="mail-stage-body">
            {creating ? (
              <form
                className="mail-editor"
                onSubmit={(event) => {
                  event.preventDefault();
                  void persistCreate();
                }}
              >
                <label className="field-label">
                  Name
                  <input autoFocus value={createDraft.label} onChange={(event) => setCreateDraft({ ...createDraft, label: event.target.value })} />
                </label>
                <GlideSelect
                  options={mailRuleEvents.map((event) => ({ value: event, label: mailEventCatalog[event].label }))}
                  value={createDraft.event}
                  onChange={(next) => {
                    const event = mailRuleEvents.find((item) => item === next);
                    if (!event) return;
                    setCreateDraft({
                      ...createDraft,
                      event,
                      scheduleDaysBefore: event === "reservation.reminder" ? 1 : null,
                      scheduleMinuteOfDay: event === "reservation.reminder" ? 9 * 60 : null,
                    });
                  }}
                  showTags={false}
                  variant="button"
                  size="md"
                  ariaLabel="Auslöser"
                />
                {createDraft.event === "reservation.reminder" ? (
                  <div className="mail-schedule">
                    <label className="field-label">
                      Tage vorher
                      <input
                        type="number"
                        min={0}
                        max={14}
                        value={createDraft.scheduleDaysBefore ?? 1}
                        onChange={(event) => setCreateDraft({ ...createDraft, scheduleDaysBefore: Number(event.target.value) })}
                      />
                    </label>
                    <label className="field-label">
                      Uhrzeit
                      <input
                        type="time"
                        value={clock(createDraft.scheduleMinuteOfDay ?? 9 * 60)}
                        onChange={(event) => {
                          const minute = minuteOfClock(event.target.value);
                          if (minute !== null) setCreateDraft({ ...createDraft, scheduleMinuteOfDay: minute });
                        }}
                      />
                    </label>
                  </div>
                ) : null}
                <label className="field-label">
                  Betreff
                  <input
                    value={createDraft.subject}
                    onFocus={() => setFocusField("subject")}
                    onChange={(event) => setCreateDraft({ ...createDraft, subject: event.target.value })}
                  />
                </label>
                <MailPlaceholders tokens={placeholders} onInsert={insertPlaceholder} />
                <label className="field-label">
                  Text
                  <textarea
                    rows={12}
                    value={createDraft.text}
                    onFocus={() => setFocusField("text")}
                    onChange={(event) => setCreateDraft({ ...createDraft, text: event.target.value })}
                  />
                </label>
                {notice ? <p className="fine-print">{notice}</p> : null}
              </form>
            ) : editing && editDraft ? (
              <form
                className="mail-editor"
                onSubmit={(event) => {
                  event.preventDefault();
                  void persist(editDraft);
                }}
              >
                {editDraft.event === "reservation.reminder" ? (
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
                  <input
                    autoFocus
                    value={editDraft.subject}
                    onFocus={() => setFocusField("subject")}
                    onChange={(event) => update({ subject: event.target.value })}
                  />
                </label>
                <MailPlaceholders tokens={placeholders} onInsert={insertPlaceholder} />
                <label className="field-label">
                  Text
                  <textarea
                    rows={12}
                    value={editDraft.text}
                    onFocus={() => setFocusField("text")}
                    onChange={(event) => update({ text: event.target.value })}
                  />
                </label>
                {notice ? <p className="fine-print">{notice}</p> : null}
              </form>
            ) : (
              <div className="mail-view">
                <p className="mail-template-subject">{preview.subject}</p>
                <p className="mail-template-body">{preview.text}</p>
                {htmlPreview ? (
                  <iframe
                    className="mail-html-frame"
                    title="HTML-Vorschau"
                    sandbox="allow-popups allow-popups-to-escape-sandbox"
                    referrerPolicy="no-referrer"
                    srcDoc={htmlPreview}
                  />
                ) : null}
                {changed ? (
                  <ActionButton action="reset" onClick={() => void persist(builtin)} disabled={!loaded || busy} />
                ) : null}
                {!current.system ? (
                  <ActionButton action="remove" onClick={() => void removeCurrent()} disabled={!loaded || busy} />
                ) : null}
                {notice ? <p className="fine-print">{notice}</p> : null}
              </div>
            )}
            </div>
          </section>
        </div>
      </Block>
      <AccountMailPreview />
    </div>
  );
}

function AccountMailPreview() {
  const [selected, setSelected] = useState<"passwort" | "einladung">("passwort");
  const [html, setHtml] = useState("");
  const items = [
    { key: "passwort" as const, label: "Passwort", when: "Nach „Passwort vergessen“." },
    { key: "einladung" as const, label: "Einladung", when: "Nur Anzeige. Die Einladung sendet weiter den bisherigen Text." },
  ];

  useEffect(() => {
    let active = true;
    void fetchItMailPreview(selected).then((result) => {
      if (!active) return;
      setHtml(result.ok ? result.data.html ?? "" : "");
    });
    return () => {
      active = false;
    };
  }, [selected]);

  return (
    <Block
      className="mail-bookings"
      title="Konto"
      count={items.length}
      note="Passwort geht als HTML und Klartext hinaus. Die Einladung bleibt ohne diese HTML-Fassung."
    >
      <div className="mail-board mail-board-pair">
        <section className="mail-column" aria-labelledby="mail-konto">
          <h3 id="mail-konto" className="mail-column-title">Vorlage</h3>
          <ul className="mail-list" role="listbox" aria-label="Konto-Mails">
            {items.map((item) => (
              <li key={item.key}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected === item.key}
                  onClick={() => setSelected(item.key)}
                >
                  <strong>{item.label}</strong>
                  <span>{item.when}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section className="mail-stage" aria-labelledby="mail-konto-vorschau">
          <h3 id="mail-konto-vorschau" className="mail-column-title">Vorschau</h3>
          <div className="mail-stage-body">
            {html ? (
              <iframe
                className="mail-html-frame"
                title="HTML-Vorschau"
                sandbox="allow-popups allow-popups-to-escape-sandbox"
                referrerPolicy="no-referrer"
                srcDoc={html}
              />
            ) : (
              <p className="fine-print">Die Vorschau wird geladen.</p>
            )}
          </div>
        </section>
      </div>
    </Block>
  );
}
