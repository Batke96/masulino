"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ActionButton } from "@/components/ui/row-action";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { changeOwnPassword, passwordChangeMessage } from "@/lib/workspace/session";

export function PasswordChangeDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  function close() {
    setCurrentPassword("");
    setNewPassword("");
    setError("");
    onOpenChange(false);
  }

  async function onSubmit(event?: FormEvent) {
    event?.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    const result = await changeOwnPassword(currentPassword, newPassword);
    setPending(false);
    if (!result.ok) {
      setError(passwordChangeMessage(result.details));
      return;
    }
    toast("Das Passwort ist geändert. Andere Sitzungen sind beendet.");
    close();
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent className="it-form-dialog" showCloseButton={false}>
        <DialogTitle>Passwort ändern</DialogTitle>
        <DialogDescription>
          Aktuelles Passwort und ein neues mit mindestens 12 Zeichen. Andere Sitzungen werden beendet.
        </DialogDescription>
        <form className="it-dialog-form" onSubmit={(event) => void onSubmit(event)}>
          {error ? <p className="staff-gate-error" role="alert">{error}</p> : null}
          <label className="field-label">Aktuelles Passwort
            <input required type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
          </label>
          <label className="field-label">Neues Passwort
            <input required type="password" minLength={12} maxLength={200} autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
          </label>
          <div className="it-dialog-actions">
            <ActionButton action="cancel" variant="soft" onClick={close} />
            <ActionButton action="edit" variant="dark" label="Passwort ändern" busy={pending} onClick={() => void onSubmit()} />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
