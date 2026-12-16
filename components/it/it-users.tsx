"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ListSearch } from "@/components/booking/booking-lists";
import { DataTable, type DataColumn } from "@/components/data-table";
import { Block } from "@/components/ui/block";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { GlideSelect } from "@/components/ui/glide-select";
import { ActionButton, RowAction } from "@/components/ui/row-action";
import {
  createStaffAccount,
  fetchStaffDirectory,
  removeStaffAccount,
  resetStaffPassword,
  staffAccountMessage,
  type IssuedAccess,
  type StaffDirectory,
  type StaffPerson,
} from "@/lib/workspace/staff-directory";

import "./it-people.css";

const userColumns: DataColumn<StaffPerson>[] = [
  { id: "name", label: "Name", kind: "text", raw: (row) => row.name, text: (row) => row.name, render: (row) => <strong>{row.name}</strong> },
  { id: "email", label: "E-Mail", kind: "text", raw: (row) => row.email, text: (row) => row.email },
  { id: "role", label: "Rolle", kind: "text", raw: (row) => row.roleLabel, text: (row) => row.roleLabel },
  { id: "location", label: "Standort", kind: "text", raw: (row) => row.locationName ?? "Gesamter Betrieb", text: (row) => row.locationName ?? "Gesamter Betrieb" },
];

export function ItUsers() {
  const [directory, setDirectory] = useState<StaffDirectory | null | undefined>(undefined);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [roleKey, setRoleKey] = useState("");
  const [locationId, setLocationId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [issued, setIssued] = useState<IssuedAccess | null>(null);

  async function reload() {
    const next = await fetchStaffDirectory();
    setDirectory(next);
    if (next && !roleKey && next.roles[0]) setRoleKey(next.roles[0].roleKey);
    if (next && !locationId && next.locations[0]) setLocationId(next.locations[0].id);
  }

  useEffect(() => {
    void reload();
  }, []);

  const selectedRole = directory?.roles.find((role) => role.roleKey === roleKey) ?? directory?.roles[0];
  const needsLocation = selectedRole?.needsLocation ?? false;
  const canCreate = Boolean(directory && selectedRole && directory.roles.length > 0 && (!needsLocation || directory.locations.length > 0));

  function closeCreate() {
    setCreating(false);
    setError("");
    setIssued(null);
  }

  async function onCreate(event?: FormEvent) {
    event?.preventDefault();
    if (!selectedRole || pending) return;
    setPending(true);
    setError("");
    const result = await createStaffAccount({
      name,
      email,
      roleKey: selectedRole.roleKey,
      locationId: needsLocation ? locationId || null : null,
    });
    setPending(false);
    if (!result.ok) {
      setError(staffAccountMessage(result.details));
      return;
    }
    setIssued(result.access);
    setName("");
    setEmail("");
    await reload();
  }

  async function onReset(person: StaffPerson) {
    if (pending) return;
    setPending(true);
    setError("");
    const result = await resetStaffPassword(person.membershipId);
    setPending(false);
    if (!result.ok) {
      setError(staffAccountMessage(result.details));
      return;
    }
    setIssued({ ...result.access, name: person.name, email: person.email, roleLabel: person.roleLabel });
  }

  async function onRemove(person: StaffPerson) {
    if (pending) return;
    setPending(true);
    setError("");
    const result = await removeStaffAccount(person.membershipId);
    setPending(false);
    if (!result.ok) {
      setError(staffAccountMessage(result.details));
      return;
    }
    await reload();
  }

  return (
    <>
      <Block
        title="Benutzer"
        count={directory ? directory.people.length : undefined}
        actions={directory ? (
          <>
            <ActionButton action="add" variant="dark" label="Konto anlegen" onClick={() => setCreating(true)} />
            <ListSearch query={query} onChange={setQuery} />
          </>
        ) : undefined}
        note="Entfernen nimmt den Zugang. Zurücksetzen setzt ein neues temporäres Passwort und beendet die Sitzungen. Buchungen, Schließungen, Pakete und das Protokoll bleiben."
      >
        {directory === undefined ? <div className="empty-state"><h3>Benutzer werden geladen.</h3></div> : null}
        {directory === null ? <div className="empty-state"><h3>Die Benutzerliste ist nicht erreichbar.</h3><p>Prüfe die Anmeldung und versuche es erneut.</p></div> : null}
        {error && !creating ? <p className="staff-gate-error" role="alert">{error}</p> : null}
        {directory ? (
          <DataTable
            rows={directory.people}
            columns={userColumns}
            rowKey={(person) => person.membershipId}
            query={query}
            onQueryChange={setQuery}
            initialSort={{ id: "name", direction: "asc" }}
            empty={<div className="empty-state"><h3>Noch niemand mit einem aktiven Zugang.</h3></div>}
            actions={(person) => person.removable ? (
              <>
                <RowAction action="reset" rowName={person.name} disabled={pending} onClick={() => void onReset(person)} />
                <RowAction action="remove" rowName={person.name} disabled={pending} onClick={() => void onRemove(person)} />
              </>
            ) : (
              <span className="fine-print">Geschützt</span>
            )}
          />
        ) : null}
      </Block>
      <Dialog open={creating} onOpenChange={(open) => { if (!open) closeCreate(); }}>
        <DialogContent className="it-form-dialog" showCloseButton={false}>
          <DialogTitle>Konto anlegen</DialogTitle>
          <DialogDescription>
            Name, E-Mail und Rolle. Das Passwort wird einmal erzeugt und hier gezeigt. Die Person ersetzt es bei der ersten Anmeldung. Es geht nicht per E-Mail.
            {directory?.roles.some((role) => role.roleKey === "tenant_owner") && directory.roles.some((role) => role.roleKey === "it")
              ? " Als Inhaber legst du hier auch den ersten IT-Zugang an. IT verwaltet danach die weiteren Konten und kann keinen Inhaber anlegen."
              : ""}
          </DialogDescription>
          {issued ? (
            <div className="it-credential" role="status">
              <strong>Zugang angelegt</strong>
              <p>Dieses Passwort wird nur jetzt angezeigt. Gib es der Person persönlich. Es geht nicht per E-Mail und nicht ins Protokoll.</p>
              <dl>
                <div><dt>E-Mail</dt><dd className="staff-gate-secret">{issued.email}</dd></div>
                <div><dt>Passwort</dt><dd className="staff-gate-secret">{issued.password}</dd></div>
              </dl>
              <div className="it-dialog-actions">
                <ActionButton action="close" variant="soft" onClick={closeCreate} />
              </div>
            </div>
          ) : (
            <form className="it-dialog-form" onSubmit={(event) => void onCreate(event)}>
              {error ? <p className="staff-gate-error" role="alert">{error}</p> : null}
              <label className="field-label">Name
                <input required maxLength={120} autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} />
              </label>
              <label className="field-label">E-Mail
                <input required type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} />
              </label>
              <label className="field-label">Rolle
                <GlideSelect
                  options={(directory?.roles ?? []).map((role) => ({ value: role.roleKey, label: role.label }))}
                  value={selectedRole?.roleKey ?? ""}
                  onChange={setRoleKey}
                  showTags={false}
                  size="md"
                  ariaLabel="Rolle"
                />
              </label>
              {needsLocation ? (
                <label className="field-label">Standort
                  <GlideSelect
                    options={(directory?.locations ?? []).map((location) => ({ value: location.id, label: location.name }))}
                    value={locationId}
                    onChange={setLocationId}
                    showTags={false}
                    size="md"
                    ariaLabel="Standort"
                  />
                </label>
              ) : null}
              <p className="fine-print">Mindestens 16 Zeichen, nur dieses eine Mal sichtbar.</p>
              <div className="it-dialog-actions">
                <ActionButton action="cancel" variant="soft" onClick={closeCreate} />
                <ActionButton action="add" variant="dark" label="Konto anlegen" disabled={!canCreate} busy={pending} onClick={() => void onCreate()} />
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={issued !== null && !creating} onOpenChange={(open) => { if (!open) setIssued(null); }}>
        <DialogContent className="it-form-dialog" showCloseButton={false}>
          <DialogTitle>Temporäres Passwort</DialogTitle>
          <DialogDescription>
            Die bisherigen Sitzungen sind beendet. Die Person ersetzt dieses Passwort bei der nächsten Anmeldung.
          </DialogDescription>
          {issued ? (
            <div className="it-credential" role="status">
              <strong>Nur jetzt sichtbar</strong>
              <p>Gib es der Person persönlich. Es geht nicht per E-Mail und nicht ins Protokoll.</p>
              <dl>
                <div><dt>E-Mail</dt><dd className="staff-gate-secret">{issued.email}</dd></div>
                <div><dt>Passwort</dt><dd className="staff-gate-secret">{issued.password}</dd></div>
              </dl>
              <div className="it-dialog-actions">
                <ActionButton action="close" variant="soft" onClick={() => setIssued(null)} />
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
