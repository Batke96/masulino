"use client"

import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react"
import { CalendarDays, Info, Trash2, User } from "lucide-react"

import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { GlideSelect } from "@/components/ui/glide-select"
import { JellyButton } from "@/components/ui/jelly-button"
import { ActionButton } from "@/components/ui/row-action"
import {
  DEMO_DATE,
  addDays,
  checkAvailability,
  compactRange,
  dayNames,
  exceptionLabels,
  formatExceptionRange,
  formatRange,
  formatShortDate,
  formatWeekdayShort,
  initialPersonalState,
  priorityLabels,
  roleLabels,
  skillKeys,
  skillLabels,
  weekdayKeys,
  dayLabels,
  type Availability,
  type AvailabilityException,
  type Employee,
  type ExceptionKind,
  type PersonalState,
  type Priority,
  type Role,
  type PlanWeek,
  type SkillKey,
  type WeekdayKey,
} from "@/lib/personal"
import { usePersonal } from "./personal-context"
import { DateField, Field, HourSelect, NumberField, Pill, useFocusReturn } from "./personal-ui"

const kindOptions = (Object.keys(exceptionLabels) as ExceptionKind[]).map((value) => ({ value, label: exceptionLabels[value] }))
const roleOptions = (Object.keys(roleLabels) as Role[]).map((value) => ({ value, label: roleLabels[value] }))
const priorityOptions = (Object.keys(priorityLabels) as Priority[]).map((value) => ({ value, label: priorityLabels[value] }))

type Sheet = {
  employee: Employee
  availability: Availability
  exceptions: AvailabilityException[]
}

function sheetFrom(state: PersonalState, id: string): Sheet | null {
  const employee = state.employees.find((item) => item.id === id)
  const availability = state.availability[id]
  if (!employee || !availability) return null
  return {
    employee,
    availability,
    exceptions: state.exceptions
      .filter((item) => item.employeeId === id)
      .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id)),
  }
}

function sameSheet(a: Sheet, b: Sheet): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

export function AvailabilityDialog() {
  const { state, availabilityEmployee, availabilityOpen, availabilityCreate, closeAvailability, releaseNewEmployee } = usePersonal()
  const employee = state.employees.find((item) => item.id === availabilityEmployee) ?? null
  const creating = availabilityCreate
  const viewState = creating
    ? {
        ...state,
        employees: [...state.employees, creating.employee],
        availability: { ...state.availability, [creating.employee.id]: creating.availability },
      }
    : state
  const activeId = creating?.employee.id ?? employee?.id ?? null
  const leaveRef = useRef<() => void>(() => closeAvailability())
  const focusReturn = useFocusReturn()
  return (
    <Dialog open={availabilityOpen && activeId !== null} onOpenChange={(open) => { if (!open) leaveRef.current() }}>
      <DialogContent showCloseButton={false} aria-describedby={undefined} className="article-dialog personal-dialog personal-dialog-wide" {...focusReturn}>
        {activeId ? (
          <EmployeeSheet
            key={activeId}
            employeeId={activeId}
            state={viewState}
            startEditing={creating !== null}
            leaveRef={leaveRef}
            onClose={closeAvailability}
            onSaved={releaseNewEmployee}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function EmployeeSheet({
  employeeId,
  state,
  startEditing = false,
  leaveRef,
  onClose,
  onSaved,
}: {
  employeeId: string
  state: PersonalState
  startEditing?: boolean
  leaveRef: MutableRefObject<() => void>
  onClose: () => void
  onSaved?: () => void
}) {
  const { commit, openDay, weeks, live, canInvite, inviteEmployee } = usePersonal()
  const saved = useMemo(() => sheetFrom(state, employeeId), [state, employeeId])
  const baseline = useMemo(() => (live ? undefined : initialPersonalState().employees.find((item) => item.id === employeeId)), [employeeId, live])
  const [editing, setEditing] = useState(startEditing)
  const [draft, setDraft] = useState<Sheet | null>(() => (startEditing && saved ? structuredClone(saved) : null))
  const [ask, setAsk] = useState(false)
  const [askRemove, setAskRemove] = useState(false)
  const [leaveIntent, setLeaveIntent] = useState<"window" | "edit">("window")
  const [hoursInvalid, setHoursInvalid] = useState(false)
  const [profileKey, setProfileKey] = useState(0)
  const pending = useRef<(() => void) | undefined>(undefined)
  const draftIds = useRef(0)
  const askPanel = useRef<HTMLDivElement>(null)
  const shown = editing && draft ? draft : saved
  const nameInvalid = Boolean(editing && draft && draft.employee.name.trim() === "")
  const dirty = Boolean(editing && draft && saved && !sameSheet(draft, saved))
  const blocked = editing && (hoursInvalid || nameInvalid)
  const scheduled = Object.values(state.plans).some((plan) => plan.shifts.some((shift) => shift.employeeId === employeeId))

  function finish(after?: () => void) {
    setAsk(false)
    setEditing(false)
    setDraft(null)
    pending.current = undefined
    onClose()
    after?.()
  }

  function endEdit() {
    setAsk(false)
    setEditing(false)
    setDraft(null)
    setHoursInvalid(false)
    pending.current = undefined
  }

  function requestLeave(after?: () => void) {
    if (ask) {
      setAsk(false)
      pending.current = undefined
      return
    }
    if (dirty) {
      pending.current = after
      setLeaveIntent("window")
      setAsk(true)
      return
    }
    finish(after)
  }

  function requestEndEdit() {
    if (ask) {
      setAsk(false)
      pending.current = undefined
      return
    }
    if (dirty) {
      pending.current = undefined
      setLeaveIntent("edit")
      setAsk(true)
      return
    }
    endEdit()
  }

  leaveRef.current = () => requestLeave()

  useEffect(() => {
    if (!ask) return
    askPanel.current?.querySelector("button")?.focus()
  }, [ask])

  function beginEdit() {
    if (!saved) return
    setDraft(structuredClone(saved))
    setHoursInvalid(false)
    setAsk(false)
    setEditing(true)
  }

  function persist() {
    if (!draft || blocked) return false
    commit(
      { type: "saveEmployeeSheet", employee: { ...draft.employee, name: draft.employee.name.trim() }, availability: draft.availability, exceptions: draft.exceptions },
      "Gespeichert",
      { description: `${draft.employee.name.trim()} ist im Dienstplan aktualisiert.` },
    )
    onSaved?.()
    return true
  }

  function saveAndStay() {
    if (!persist()) return
    setEditing(false)
    setDraft(null)
    setAsk(false)
  }

  function saveAndLeave() {
    if (!persist()) return
    if (leaveIntent === "edit") {
      endEdit()
      return
    }
    finish(pending.current)
  }

  function discardAndLeave() {
    if (leaveIntent === "edit") {
      endEdit()
      return
    }
    finish(pending.current)
  }

  function resetProfile() {
    if (!baseline || !draft) return
    setDraft({ ...draft, employee: structuredClone(baseline) })
    setProfileKey((value) => value + 1)
  }

  if (!shown || !saved) return null
  const employee = shown.employee
  const conflicts = conflictRows(weeks, state, employee.id, shown.availability, mergedExceptions(state, employee.id, shown.exceptions))
  const profileChanged = Boolean(baseline) && JSON.stringify(employee) !== JSON.stringify(baseline)

  return (
    <>
      <div className="personal-dialog-titlebar">
        <DialogTitle className="personal-dialog-title">
          <User size={20} strokeWidth={1.8} aria-hidden="true" />
          {editing && draft ? (
            <input
              className="personal-dialog-name"
              aria-label="Name"
              value={draft.employee.name}
              disabled={ask}
              autoFocus={draft.employee.name.trim() === ""}
              aria-invalid={nameInvalid}
              onChange={(event) => setDraft({ ...draft, employee: { ...draft.employee, name: event.target.value } })}
            />
          ) : (
            employee.name
          )}
        </DialogTitle>
        {ask ? null : (
          <div className="request-actions personal-dialog-actions">
            {editing && profileChanged ? <ActionButton action="reset" variant="icon" onClick={resetProfile} /> : null}
            {editing ? (
              <ActionButton action="save" variant="icon" disabled={!dirty || blocked} onClick={saveAndStay} />
            ) : (
              <ActionButton action="edit" variant="icon" onClick={beginEdit} />
            )}
            {!startEditing && !editing ? (
              <ActionButton
                action="remove"
                variant="icon"
                label={`${employee.name} entfernen`}
                onClick={() => {
                  if (scheduled) setAskRemove(true)
                  else {
                    commit({ type: "removeEmployee", id: employee.id }, "Mitarbeiter entfernt", { description: employee.name, undoable: false })
                    finish()
                  }
                }}
              />
            ) : null}
            <ActionButton action="close" variant="icon" onClick={() => { if (editing) requestEndEdit(); else requestLeave() }} />
          </div>
        )}
      </div>
      <fieldset className="personal-sheet" disabled={ask}>
        {editing && draft ? (
          <>
            <ProfileEditor
              key={profileKey}
              employee={draft.employee}
              onEmployee={(next) => setDraft({ ...draft, employee: next })}
              onInvalid={setHoursInvalid}
            />
            <AvailabilityEditor
              availability={draft.availability}
              onChange={(availability) => setDraft({ ...draft, availability })}
            />
            <ConflictList rows={conflicts} onOpenDay={(weekId, date) => requestLeave(() => openDay(weekId, date))} />
            <ExceptionEditor
              employeeId={draft.employee.id}
              name={draft.employee.name}
              exceptions={draft.exceptions}
              onChange={(exceptions) => setDraft({ ...draft, exceptions })}
              nextId={() => {
                draftIds.current += 1
                return `draft-${draftIds.current}`
              }}
            />
          </>
        ) : (
          <>
            <ProfileView employee={saved.employee} />
            {canInvite && !saved.employee.principalId ? (
              <div className="request-actions">
                <ActionButton
                  action="invite"
                  variant="soft"
                  disabled={!saved.employee.email.trim()}
                  onClick={() => void inviteEmployee(saved.employee.id)}
                />
                {saved.employee.invited ? <Pill tone="blue">Einladung offen</Pill> : null}
                {!saved.employee.email.trim() ? <p className="personal-field-hint">Einladen geht erst mit E-Mail.</p> : null}
              </div>
            ) : null}
            {saved.employee.principalId ? <p className="personal-field-hint">Diese Person hat ein Login.</p> : null}
            <AvailabilityView availability={saved.availability} />
            <ConflictList rows={conflicts} onOpenDay={(weekId, date) => requestLeave(() => openDay(weekId, date))} />
            <ExceptionView
              employeeId={saved.employee.id}
              name={saved.employee.name}
              exceptions={saved.exceptions}
              onAdd={(exception) =>
                commit(
                  { type: "addException", exception },
                  "Ausnahme hinzugefügt",
                  { description: `${saved.employee.name}: ${formatExceptionRange(exception.startDate, exception.endDate)}` },
                )
              }
              onRemove={(id) => {
                const item = saved.exceptions.find((entry) => entry.id === id)
                commit(
                  { type: "removeException", id },
                  "Ausnahme entfernt",
                  { description: item ? `${saved.employee.name}: ${formatExceptionRange(item.startDate, item.endDate)}` : saved.employee.name },
                )
              }}
            />
          </>
        )}
      </fieldset>
      {askRemove ? (
        <div className="callout blue personal-note" role="group" aria-labelledby="remove-question">
          <Info size={20} strokeWidth={1.8} aria-hidden="true" />
          <div>
            <strong id="remove-question">{employee.name} ist noch im Dienstplan eingetragen</strong>
            <p>Beim Entfernen fallen die Schichten dieser Person weg. Stempel bleiben als Nachweis.</p>
            <div className="request-actions">
              <ActionButton action="cancel" variant="soft" onClick={() => setAskRemove(false)} />
              <ActionButton
                action="remove"
                variant="dark"
                onClick={() => {
                  commit({ type: "removeEmployee", id: employee.id }, "Mitarbeiter entfernt", { description: `${employee.name} und die zugehörigen Schichten.`, undoable: false })
                  finish()
                }}
              />
            </div>
          </div>
        </div>
      ) : null}
      {ask ? (
        <div ref={askPanel} className="callout blue personal-note" role="group" aria-labelledby="save-question">
          <Info size={20} strokeWidth={1.8} aria-hidden="true" />
          <div>
            <strong id="save-question">Änderungen speichern?</strong>
            <p>
              {leaveIntent === "edit"
                ? `Die Änderungen an ${employee.name} sind noch nicht gespeichert. Sollen sie übernommen werden?`
                : `Die Änderungen an ${employee.name} sind noch nicht gespeichert. Sollen sie übernommen werden, bevor das Fenster schließt?`}
            </p>
            {blocked ? <p>{nameInvalid ? "Der Name darf nicht leer sein. Speichern bleibt gesperrt, bis ein Name steht." : "Die Stunden sind noch nicht gültig. Speichern bleibt gesperrt, bis die Eingabe passt."}</p> : null}
            <div className="request-actions">
              <ActionButton action="cancel" variant="soft" onClick={() => { setAsk(false); pending.current = undefined }} />
              <ActionButton action="discard" variant="soft" onClick={discardAndLeave} />
              <ActionButton action="save" variant="dark" disabled={blocked} onClick={saveAndLeave} />
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}

function mergedExceptions(state: PersonalState, employeeId: string, own: readonly AvailabilityException[]): AvailabilityException[] {
  return [...state.exceptions.filter((item) => item.employeeId !== employeeId), ...own]
}

function conflictRows(weeks: readonly PlanWeek[], state: PersonalState, employeeId: string, availability: Availability, exceptions: readonly AvailabilityException[]) {
  return weeks.flatMap((week) =>
    (state.plans[week.id]?.shifts ?? [])
      .filter((shift) => shift.employeeId === employeeId)
      .map((shift) => ({ week, shift, fit: checkAvailability(availability, exceptions, employeeId, shift.date, shift.start, shift.end) }))
      .filter((item) => !item.fit.ok),
  )
}

function ProfileView({ employee }: { employee: Employee }) {
  const skills = skillKeys.filter((skill) => employee.skills[skill])
  return (
    <section className="personal-section" aria-label="Profil">
      <div className="section-head">
        <h2>Profil</h2>
      </div>
      <div className="personal-form">
        <dl className="personal-person-facts">
          <div>
            <dt>E-Mail</dt>
            <dd>{employee.email || "Keine"}</dd>
          </div>
          <div>
            <dt>Rolle</dt>
            <dd>{roleLabels[employee.role]}</dd>
          </div>
          <div>
            <dt>Priorität</dt>
            <dd>{priorityLabels[employee.priority]}</dd>
          </div>
          <div>
            <dt>Soll</dt>
            <dd>{employee.targetHours} Std./Woche</dd>
          </div>
          <div>
            <dt>Höchstens</dt>
            <dd>{employee.maxHours} Std./Woche</dd>
          </div>
        </dl>
        <div className="personal-skills">
          <span className="personal-field-label">Fähigkeiten</span>
          <div className="personal-pills">
            {skills.length > 0 ? skills.map((skill) => <Pill key={skill}>{skillLabels[skill]}</Pill>) : <Pill>Keine Zusatzfähigkeit</Pill>}
          </div>
        </div>
      </div>
    </section>
  )
}

function AvailabilityView({ availability }: { availability: Availability }) {
  return (
    <section className="personal-section" aria-label="Regelmäßige Verfügbarkeit">
      <div className="section-head">
        <h2>Regelmäßige Verfügbarkeit</h2>
      </div>
      <div className="personal-availability-grid-wrap">
        <table className="personal-availability-grid">
          <thead>
            <tr>
              {weekdayKeys.map((key) => (
                <th key={key} scope="col">{dayNames[key]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              {weekdayKeys.map((key) => {
                const day = availability[key]
                return (
                  <td key={key} data-available={day.available ? "true" : "false"}>
                    {day.available ? compactRange(day.from, day.to) : "nicht verfügbar"}
                  </td>
                )
              })}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  )
}

function ExceptionView({
  employeeId,
  name,
  exceptions,
  onAdd,
  onRemove,
}: {
  employeeId: string
  name: string
  exceptions: readonly AvailabilityException[]
  onAdd: (exception: Omit<AvailabilityException, "id">) => void
  onRemove: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <section className="personal-section" aria-label="Ausnahmen">
      <div className="section-head">
        <h2>Ausnahmen</h2>
        <ActionButton action="add" variant="icon" onClick={() => setOpen((value) => !value)} />
      </div>
      {open ? <ExceptionComposer employeeId={employeeId} name={name} exceptions={exceptions} onAdd={onAdd} /> : null}
      {exceptions.length === 0 ? (
        <EmptyExceptions note="Urlaub und einzelne freie Tage erscheinen hier." />
      ) : (
        <ul className="personal-exception-list">
          {exceptions.map((item) => (
            <li key={item.id}>
              <CalendarDays size={16} strokeWidth={1.8} aria-hidden="true" />
              <span>
                <strong>{formatExceptionRange(item.startDate, item.endDate)}</strong>
              </span>
              <Pill tone={item.kind === "urlaub" || item.kind === "zusatz" ? "blue" : "amber"}>{exceptionLabels[item.kind]}</Pill>
              <ActionButton
                action="remove"
                variant="icon"
                label={`Ausnahme ${formatExceptionRange(item.startDate, item.endDate)} entfernen`}
                onClick={() => onRemove(item.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function EmptyExceptions({ note }: { note: string }) {
  return (
    <div className="empty-state personal-empty">
      <h3>Keine Ausnahmen eingetragen</h3>
      <p>{note}</p>
    </div>
  )
}

function ProfileEditor({
  employee,
  onEmployee,
  onInvalid,
}: {
  employee: Employee
  onEmployee: (employee: Employee) => void
  onInvalid: (invalid: boolean) => void
}) {
  const [target, setTarget] = useState(String(employee.targetHours))
  const [max, setMax] = useState(String(employee.maxHours))
  const parsedTarget = parseHours(target)
  const parsedMax = parseHours(max)
  let error: string | null = null
  if (parsedTarget === null || parsedMax === null) error = "Stunden bitte als ganze Zahl von 0 bis 99 angeben."
  else if (parsedMax < 1) error = "Die Höchststunden müssen mindestens 1 betragen."
  else if (parsedTarget > parsedMax) error = "Die Soll-Stunden dürfen die Höchststunden nicht übersteigen."

  useEffect(() => {
    onInvalid(Boolean(error))
  }, [error, onInvalid])

  function changeHours(nextTarget: string, nextMax: string) {
    setTarget(nextTarget)
    setMax(nextMax)
    const a = parseHours(nextTarget)
    const b = parseHours(nextMax)
    if (a !== null && b !== null && b >= 1 && a <= b) onEmployee({ ...employee, targetHours: a, maxHours: b })
  }

  function setSkill(skill: SkillKey, value: boolean) {
    onEmployee({ ...employee, skills: { ...employee.skills, [skill]: value } })
  }

  const cleaning = employee.skills.reinigung
  return (
    <section className="personal-section" aria-label="Profil">
      <div className="section-head">
        <h2>Profil</h2>
      </div>
      <div className="personal-form">
        <div className="personal-profile-grid">
          <div className="personal-field">
            <span className="personal-field-label">E-Mail</span>
            <input
              className="personal-input"
              type="email"
              aria-label={`E-Mail von ${employee.name || "der neuen Person"}`}
              value={employee.email}
              onChange={(event) => onEmployee({ ...employee, email: event.target.value })}
            />
          </div>
          <div className="personal-field">
            <span className="personal-field-label">Rolle</span>
            <GlideSelect
              className="personal-select"
              options={roleOptions}
              value={employee.role}
              onChange={(value) => onEmployee({ ...employee, role: value as Role })}
              showTags={false}
              size="md"
              ariaLabel={`Rolle von ${employee.name}`}
            />
          </div>
          <div className="personal-field">
            <span className="personal-field-label">Priorität</span>
            <GlideSelect
              className="personal-select"
              options={priorityOptions}
              value={employee.priority}
              onChange={(value) => onEmployee({ ...employee, priority: value as Priority })}
              showTags={false}
              size="md"
              ariaLabel={`Priorität von ${employee.name}`}
            />
          </div>
          <NumberField label="Soll" value={target} onChange={(value) => changeHours(value, max)} min={0} max={99} suffix="Std." invalid={Boolean(error)} />
          <NumberField label="Höchstens" value={max} onChange={(value) => changeHours(target, value)} min={1} max={99} suffix="Std." invalid={Boolean(error)} />
        </div>
        {error ? (
          <p className="personal-field-error" role="alert">
            {error}
          </p>
        ) : null}
        <fieldset className="personal-skills">
          <legend className="personal-field-label">Fähigkeiten</legend>
          <div className="personal-skill-grid">
            {skillKeys.map((skill) => (
              <label key={skill} className="personal-check">
                <Checkbox checked={employee.skills[skill]} onCheckedChange={(value) => setSkill(skill, value === true)} />
                <span>{skillLabels[skill]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="personal-field-hint">
          {cleaning
            ? `${employee.name} wird nach dem Speichern für Toilettenkontrolle und wiederkehrende Reinigungsdienste eingeplant.`
            : `${employee.name} wird nach dem Speichern nicht für Reinigungsdienste eingeplant. Ohne andere Person mit dieser Fähigkeit meldet die Planprüfung einen offenen Punkt.`}
          {employee.role === "reinigungskraft" ? " Reinigungskräfte zählen nicht zur Besetzung im Gästebetrieb." : ""}
        </p>
      </div>
    </section>
  )
}

function parseHours(value: string): number | null {
  if (!/^\d{1,2}$/.test(value.trim())) return null
  return Number(value)
}

function AvailabilityEditor({
  availability,
  onChange,
}: {
  availability: Availability
  onChange: (availability: Availability) => void
}) {
  return (
    <section className="personal-section" aria-label="Regelmäßige Verfügbarkeit">
      <div className="section-head">
        <h2>Regelmäßige Verfügbarkeit</h2>
      </div>
      <div className="personal-week-edit">
        {weekdayKeys.map((key) => {
          const day = availability[key]
          return (
            <div key={key} className="personal-week-edit-row">
              <span className="personal-week-edit-day">{dayNames[key]}</span>
              <label className="personal-check personal-week-edit-check">
                <Checkbox
                  checked={day.available}
                  aria-label={`${dayNames[key]} verfügbar`}
                  onCheckedChange={(value) => onChange({ ...availability, [key]: { ...day, available: value === true } })}
                />
                <span>Verfügbar</span>
              </label>
              {day.available ? (
                <>
                  <div className="personal-week-edit-time">
                    <span className="personal-field-label">Von</span>
                    <HourSelect
                      label={`Verfügbar von, ${dayNames[key]}`}
                      from={6}
                      to={22}
                      value={day.from}
                      onChange={(from) => onChange({ ...availability, [key]: { ...day, from, to: Math.max(day.to, from + 60) } })}
                    />
                  </div>
                  <div className="personal-week-edit-time">
                    <span className="personal-field-label">Bis</span>
                    <HourSelect
                      label={`Verfügbar bis, ${dayNames[key]}`}
                      from={(day.from + 60) / 60}
                      to={23}
                      value={day.to}
                      onChange={(to) => onChange({ ...availability, [key]: { ...day, to } })}
                    />
                  </div>
                </>
              ) : (
                <p className="personal-week-edit-off">nicht verfügbar</p>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

function ConflictList({
  rows,
  onOpenDay,
}: {
  rows: ReturnType<typeof conflictRows>
  onOpenDay: (weekId: string, date: string) => void
}) {
  if (rows.length === 0) return null
  return (
    <div className="callout blue personal-issues" role="status">
      <Info size={22} strokeWidth={1.8} aria-hidden="true" />
      <div>
        <strong>{rows.length === 1 ? "1 Schicht liegt außerhalb der Verfügbarkeit" : `${rows.length} Schichten liegen außerhalb der Verfügbarkeit`}</strong>
        <ul className="personal-issue-list">
          {rows.map(({ week, shift, fit }) => (
            <li key={shift.id}>
              <span className="personal-issue-text">
                {formatWeekdayShort(shift.date)}, {formatShortDate(shift.date)} {formatRange(shift.start, shift.end)}: {fit.ok ? "" : fit.reason}
              </span>
              <JellyButton variant="soft" onClick={() => onOpenDay(week.id, shift.date)}>
                Im Dienstplan ansehen
              </JellyButton>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function ExceptionEditor({
  employeeId,
  name,
  exceptions,
  onChange,
  nextId,
}: {
  employeeId: string
  name: string
  exceptions: AvailabilityException[]
  onChange: (exceptions: AvailabilityException[]) => void
  nextId: () => string
}) {
  return (
    <section className="personal-section" aria-label="Ausnahmen">
      <div className="section-head">
        <h2>Ausnahmen</h2>
      </div>
      <ExceptionComposer
        employeeId={employeeId}
        name={name}
        exceptions={exceptions}
        onAdd={(exception) => {
          const next = [...exceptions, { ...exception, id: nextId() }]
          next.sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id))
          onChange(next)
        }}
      />
      {exceptions.length === 0 ? (
        <EmptyExceptions note="Urlaub und einzelne freie Tage erscheinen hier und gelten nach dem Speichern." />
      ) : (
        <ul className="personal-exception-list">
          {exceptions.map((item) => (
            <li key={item.id}>
              <CalendarDays size={16} strokeWidth={1.8} aria-hidden="true" />
              <span>
                <strong>{formatExceptionRange(item.startDate, item.endDate)}</strong>
              </span>
              <Pill tone={item.kind === "urlaub" || item.kind === "zusatz" ? "blue" : "amber"}>{exceptionLabels[item.kind]}</Pill>
              <JellyButton
                variant="icon"
                className="personal-icon-button"
                aria-label={`Ausnahme ${formatExceptionRange(item.startDate, item.endDate)} entfernen`}
                onClick={() => onChange(exceptions.filter((entry) => entry.id !== item.id))}
              >
                <Trash2 size={16} strokeWidth={1.8} aria-hidden="true" />
              </JellyButton>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function ExceptionComposer({
  employeeId,
  name,
  exceptions,
  onAdd,
}: {
  employeeId: string
  name: string
  exceptions: readonly AvailabilityException[]
  onAdd: (exception: Omit<AvailabilityException, "id">) => void
}) {
  const [kind, setKind] = useState<ExceptionKind>("ganztags")
  const [startDate, setStartDate] = useState(addDays(DEMO_DATE, 2))
  const [endDate, setEndDate] = useState(addDays(DEMO_DATE, 2))
  const [weekdays, setWeekdays] = useState<WeekdayKey[]>([...weekdayKeys])
  const [from, setFrom] = useState(8 * 60)
  const [to, setTo] = useState(20 * 60)
  const ranged = kind === "urlaub" || kind === "zusatz"
  const effectiveEnd = ranged ? (endDate < startDate ? startDate : endDate) : startDate
  const overlap = exceptions.some((item) => item.kind !== "zusatz" && kind !== "zusatz" && item.startDate <= effectiveEnd && startDate <= item.endDate)

  function addException() {
    if (overlap) return
    if (kind === "zusatz") {
      onAdd({ employeeId, startDate, endDate: effectiveEnd, kind, weekdays, from, to })
      return
    }
    onAdd({ employeeId, startDate, endDate: effectiveEnd, kind })
  }

  return (
    <div className="personal-exception-form">
      <div className="personal-compact-row">
        <DateField label={ranged ? "Von" : "Datum"} value={startDate} min={DEMO_DATE} onChange={(next) => { setStartDate(next); if (endDate < next) setEndDate(next) }} />
        <Field label="Art">
          <GlideSelect className="personal-select" options={kindOptions} value={kind} onChange={(next) => setKind(next as ExceptionKind)} showTags={false} size="md" ariaLabel="Art der Ausnahme" />
        </Field>
        {ranged ? <DateField label="Bis" value={effectiveEnd} min={startDate} onChange={setEndDate} /> : null}
        {kind === "zusatz" ? (
          <>
            <HourSelect label="Zusätzlich von" from={6} to={22} value={from} onChange={(next) => { setFrom(next); if (to < next + 60) setTo(next + 60) }} />
            <HourSelect label="Zusätzlich bis" from={(from + 60) / 60} to={23} value={to} onChange={setTo} />
          </>
        ) : null}
        <ActionButton action="add" variant="dark" disabled={overlap} onClick={addException} />
      </div>
      {kind === "zusatz" ? (
        <div className="personal-skill-grid">
          {weekdayKeys.map((key) => (
            <label key={key} className="personal-check">
              <Checkbox
                checked={weekdays.includes(key)}
                onCheckedChange={(value) => setWeekdays((current) => (value === true ? [...current, key] : current.filter((item) => item !== key)))}
              />
              <span>{dayLabels[key]}</span>
            </label>
          ))}
        </div>
      ) : null}
      {overlap ? (
        <p className="personal-field-error" role="alert">
          Für diesen Zeitraum besteht bereits eine Ausnahme von {name}.
        </p>
      ) : null}
    </div>
  )
}
