"use client";

import { useEffect, useRef, useState } from "react";
import { CircleHelp, Info, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { JellyRadio } from "@/components/ui/jelly-radio";
import { ActionButton } from "@/components/ui/row-action";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { IntakeSettings } from "@/lib/workspace/client";

const fullItems = [
  { value: "keep", label: "Anfrage behalten" },
  { value: "reject", label: "Website ablehnen" },
];

const openItems = [
  { value: "new", label: "Nur neue Anfragen" },
  { value: "open", label: "Offene Anfragen mitprüfen" },
];

const jellyTone = {
  chipColor: "var(--muted)",
  activeColor: "var(--ink)",
  textColor: "var(--text-secondary)",
  activeTextColor: "var(--ink-foreground)",
};

function sameRules(left: IntakeSettings, right: IntakeSettings): boolean {
  return (
    left.acceptBirthday === right.acceptBirthday &&
    left.acceptKita === right.acceptKita &&
    left.keepFull === right.keepFull &&
    left.acceptOpen === right.acceptOpen
  );
}

function RuleHelp({ label, text }: { label: string; text: string }) {
  return (
    <TooltipProvider delayDuration={400}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" className="intake-rules-help" aria-label={label}>
            <CircleHelp size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={8} className="intake-rules-help-text">
          {text}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export function IntakeRulesDialog({
  open,
  settings,
  canSave,
  busy,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  settings: IntakeSettings;
  canSave: boolean;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (next: IntakeSettings) => Promise<void>;
}) {
  const [draft, setDraft] = useState(settings);
  const [ask, setAsk] = useState(false);
  const askPanel = useRef<HTMLDivElement>(null);
  const dirty = !sameRules(draft, settings);

  useEffect(() => {
    if (!open) return;
    setDraft(settings);
    setAsk(false);
  }, [open, settings]);

  useEffect(() => {
    if (!ask) return;
    askPanel.current?.querySelector("button")?.focus();
  }, [ask]);

  function requestClose() {
    if (busy) return;
    if (ask) {
      setAsk(false);
      return;
    }
    if (dirty) {
      setAsk(true);
      return;
    }
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) onOpenChange(true);
        else requestClose();
      }}
    >
      <DialogContent showCloseButton={false} className="intake-rules-dialog">
        <div className="intake-rules-head">
          <DialogTitle>Regeln zur automatischen Annahme</DialogTitle>
          <button type="button" className="icon-button" aria-label="Schließen" onClick={requestClose}>
            <X size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
        <DialogDescription>
          Diese Regeln gelten, sobald Automatisch annehmen an ist. Ein Zeitfenster ist ein fester Block an einem Tag, zum Beispiel Samstag 10:00–14:00 Uhr. Voll heißt: für diese Personenzahl ist in diesem Zeitfenster kein Tisch mehr frei.
        </DialogDescription>
        <div className="intake-rules">
          <label className="intake-auto">
            <Switch
              checked={draft.acceptBirthday}
              disabled={!canSave || busy}
              onCheckedChange={(value) => setDraft((current) => ({ ...current, acceptBirthday: value }))}
              aria-label="Geburtstage automatisch annehmen"
            />
            <span>Geburtstage automatisch annehmen</span>
          </label>
          <label className="intake-auto">
            <Switch
              checked={draft.acceptKita}
              disabled={!canSave || busy}
              onCheckedChange={(value) => setDraft((current) => ({ ...current, acceptKita: value }))}
              aria-label="Kita automatisch annehmen"
            />
            <span>Kita automatisch annehmen</span>
          </label>
          <div className="intake-rules-choice">
            <div className="intake-rules-choice-head">
              <p>Was passiert mit Anfragen bei vollen Zeitfenstern?</p>
              <RuleHelp
                label="Volle Zeitfenster erklären"
                text="Die Website schickt die Anfrage an das ERP. Ist in diesem Zeitfenster kein Tisch frei, entscheidet diese Wahl."
              />
            </div>
            <JellyRadio
              ariaLabel="Was passiert mit Anfragen bei vollen Zeitfenstern?"
              items={fullItems}
              value={draft.keepFull ? "keep" : "reject"}
              disabled={!canSave || busy}
              onChange={(value) => setDraft((current) => ({ ...current, keepFull: value === "keep" }))}
              {...jellyTone}
            />
            <p className="intake-rules-note">
              {draft.keepFull
                ? "Das Zeitfenster ist voll. Die Anfrage bleibt unter Anfragen."
                : "Das Zeitfenster ist voll. Die Anfrage wird nicht angenommen."}
            </p>
          </div>
          <div className="intake-rules-choice">
            <div className="intake-rules-choice-head">
              <p>Was passiert mit offenen Anfragen?</p>
              <RuleHelp
                label="Offene Anfragen erklären"
                text="Offen heißt: die Anfrage liegt schon unter Anfragen und ist noch keine Buchung."
              />
            </div>
            <JellyRadio
              ariaLabel="Was passiert mit offenen Anfragen?"
              items={openItems}
              value={draft.acceptOpen ? "open" : "new"}
              disabled={!canSave || busy}
              onChange={(value) => setDraft((current) => ({ ...current, acceptOpen: value === "open" }))}
              {...jellyTone}
            />
            <p className="intake-rules-note">
              {draft.acceptOpen
                ? "Beim Speichern siehst du zuerst die Zuordnung. Nach Ja werden freie Zeitfenster angenommen."
                : "Schon offene Anfragen bleiben liegen, bis Personal sie annimmt."}
            </p>
          </div>
        </div>
        {ask ? (
          <div ref={askPanel} className="callout blue intake-rules-ask" role="group" aria-labelledby="intake-save-question">
            <Info size={20} strokeWidth={1.8} aria-hidden="true" />
            <div>
              <strong id="intake-save-question">Änderungen speichern?</strong>
              <p>Die Regeln sind noch nicht gespeichert. Sollen sie übernommen werden, bevor das Fenster schließt?</p>
              <div className="intake-rules-actions">
                <ActionButton action="cancel" variant="soft" disabled={busy} onClick={() => setAsk(false)} />
                <ActionButton
                  action="discard"
                  variant="soft"
                  disabled={busy}
                  onClick={() => {
                    setAsk(false);
                    onOpenChange(false);
                  }}
                />
                <ActionButton
                  action="save"
                  variant="dark"
                  disabled={!canSave || busy}
                  onClick={() => {
                    void onSave(draft);
                  }}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="intake-rules-actions">
            <ActionButton action="cancel" onClick={requestClose} disabled={busy} />
            <ActionButton
              action="save"
              variant="dark"
              disabled={!canSave || busy}
              onClick={() => {
                void onSave(draft);
              }}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
