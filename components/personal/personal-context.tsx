"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { toast } from "sonner"

import {
  DEMO_CLOCK_START,
  DEMO_DATE,
  dayPersons,
  emptyPersonalState,
  initialPersonalState,
  localIsoDate,
  newEmployeeDraft,
  personalReducer,
  planningWeeks,
  type PersonalAction,
  type PersonalState,
  type PlanWeek,
} from "@/lib/personal"
import { isWorkspaceMode } from "@/lib/workspace/client"
import {
  fetchPersonalState,
  invitePersonalEmployee,
  persistPathFor,
  removePersonalEmployee,
  savePersonalState,
} from "@/lib/workspace/personal-client"

export type PersonalTab = "dienstplan" | "mitarbeiter" | "zeiterfassung" | "regeln"

type CommitOptions = { description?: string; undoable?: boolean }

type PersonalContextValue = {
  state: PersonalState
  live: boolean
  canInvite: boolean
  dispatch: (action: PersonalAction) => void
  commit: (action: PersonalAction, title: string, options?: CommitOptions) => void
  inviteEmployee: (employeeId: string) => Promise<void>
  tab: PersonalTab
  setTab: (tab: PersonalTab) => void
  weeks: PlanWeek[]
  week: PlanWeek
  weekId: string
  setWeekId: (id: string) => void
  date: string
  setDate: (date: string) => void
  availabilityEmployee: string
  availabilityOpen: boolean
  availabilityCreate: ReturnType<typeof newEmployeeDraft> | null
  openAvailability: (employeeId: string) => void
  startNewEmployee: () => void
  releaseNewEmployee: () => void
  closeAvailability: () => void
  openDay: (weekId: string, date: string) => void
  clock: number
  advanceClock: (minutes: number) => void
}

const PersonalContext = createContext<PersonalContextValue | null>(null)

export function usePersonal(): PersonalContextValue {
  const value = useContext(PersonalContext)
  if (!value) throw new Error("usePersonal braucht den PersonalProvider.")
  return value
}

function busiestDate(week: PlanWeek): string {
  if (week.days.some((day) => day.date === DEMO_DATE)) return DEMO_DATE
  return [...week.days].sort((a, b) => dayPersons(b) - dayPersons(a))[0]?.date ?? week.start
}

function startingState(): PersonalState {
  return isWorkspaceMode() ? emptyPersonalState() : initialPersonalState()
}

export function PersonalProvider({ children }: { children: ReactNode }) {
  const live = isWorkspaceMode()
  const [state, dispatch] = useReducer(personalReducer, undefined, startingState)
  const [ready, setReady] = useState(!live)
  const [tab, setTab] = useState<PersonalTab>("dienstplan")
  const [weeks] = useState(() => planningWeeks(localIsoDate()))
  const [weekId, setWeekIdState] = useState(weeks[0]!.id)
  const [date, setDate] = useState(busiestDate(weeks[0]!))
  const [availabilityEmployee, setAvailabilityEmployee] = useState("")
  const [availabilityOpen, setAvailabilityOpen] = useState(false)
  const [availabilityCreate, setAvailabilityCreate] = useState<ReturnType<typeof newEmployeeDraft> | null>(null)
  const [clockExtra, setClockExtra] = useState(0)
  const [clockTicks, setClockTicks] = useState(0)
  const canInvite = live

  const snapshot = useRef(state)
  useEffect(() => {
    snapshot.current = state
  }, [state])

  useEffect(() => {
    if (!live) return
    let cancelled = false
    void fetchPersonalState().then((loaded) => {
      if (cancelled) return
      if (loaded) dispatch({ type: "restore", state: loaded })
      setReady(true)
    })
    return () => {
      cancelled = true
    }
  }, [live])

  useEffect(() => {
    const id = window.setInterval(() => setClockTicks((value) => value + 1), 60_000)
    return () => window.clearInterval(id)
  }, [])

  const week = weeks.find((item) => item.id === weekId) ?? weeks[0]!

  const setWeekId = useCallback((id: string) => {
    const next = weeks.find((item) => item.id === id)
    if (!next) return
    setWeekIdState(id)
    setDate(busiestDate(next))
  }, [weeks])

  const persist = useCallback(async (action: PersonalAction, next: PersonalState, before: PersonalState) => {
    if (!live) return next
    const saved =
      action.type === "removeEmployee"
        ? await removePersonalEmployee(action.id)
        : await savePersonalState(persistPathFor(action.type), next)
    if (!saved) {
      dispatch({ type: "restore", state: before })
      toast("Nicht gespeichert", { description: "Die Personaldaten konnten nicht geschrieben werden." })
      return before
    }
    dispatch({ type: "restore", state: saved })
    return saved
  }, [live])

  const dispatchAndSave = useCallback(
    (action: PersonalAction) => {
      const before = snapshot.current
      const next = personalReducer(before, action)
      dispatch({ type: "restore", state: next })
      void persist(action, next, before)
    },
    [persist],
  )

  const commit = useCallback(
    (action: PersonalAction, title: string, options?: CommitOptions) => {
      const before = snapshot.current
      const next = personalReducer(before, action)
      dispatch({ type: "restore", state: next })
      void persist(action, next, before).then((saved) => {
        if (saved === before && live) return
        toast(title, {
          description: options?.description,
          action:
            options?.undoable === false
              ? undefined
              : {
                  label: "Rückgängig",
                  onClick: () => {
                    dispatch({ type: "restore", state: before })
                    void persist({ type: "restore", state: before }, before, saved)
                  },
                },
        })
      })
    },
    [live, persist],
  )

  const inviteEmployee = useCallback(async (employeeId: string) => {
    if (!live) {
      toast("Einladung bleibt in der Demo aus")
      return
    }
    const result = await invitePersonalEmployee(employeeId)
    if (!result) {
      toast("Einladung nicht gespeichert")
      return
    }
    dispatch({ type: "restore", state: result.state })
    toast(result.mailed ? "Einladung verschickt" : "Einladung gespeichert", {
      description: result.mailed ? "Die Mail mit dem Link ist rausgegangen." : "Es ging keine Mail raus. Der Link liegt in der Einladung.",
    })
  }, [live])

  const openAvailability = useCallback((employeeId: string) => {
    setAvailabilityCreate(null)
    setAvailabilityEmployee(employeeId)
    setAvailabilityOpen(true)
  }, [])

  const startNewEmployee = useCallback(() => {
    const draft = newEmployeeDraft(snapshot.current.employees)
    if (live) draft.employee.id = crypto.randomUUID()
    setAvailabilityCreate(draft)
    setAvailabilityEmployee(draft.employee.id)
    setAvailabilityOpen(true)
  }, [live])

  const releaseNewEmployee = useCallback(() => setAvailabilityCreate(null), [])

  const closeAvailability = useCallback(() => {
    setAvailabilityOpen(false)
    setAvailabilityCreate(null)
  }, [])

  const openDay = useCallback(
    (targetWeek: string, targetDate: string) => {
      setWeekIdState(targetWeek)
      setDate(targetDate)
      setTab("dienstplan")
    },
    [],
  )

  const advanceClock = useCallback((minutes: number) => setClockExtra((value) => value + minutes), [])

  const clock = Math.min(24 * 60 - 1, DEMO_CLOCK_START + clockExtra + clockTicks)

  const value = useMemo<PersonalContextValue>(
    () => ({
      state,
      live,
      canInvite,
      dispatch: dispatchAndSave,
      commit,
      inviteEmployee,
      tab,
      setTab,
      weeks,
      week,
      weekId,
      setWeekId,
      date,
      setDate,
      availabilityEmployee,
      availabilityOpen,
      availabilityCreate,
      openAvailability,
      startNewEmployee,
      releaseNewEmployee,
      closeAvailability,
      openDay,
      clock,
      advanceClock,
    }),
    [state, live, canInvite, dispatchAndSave, commit, inviteEmployee, tab, weeks, week, weekId, setWeekId, date, availabilityEmployee, availabilityOpen, availabilityCreate, openAvailability, startNewEmployee, releaseNewEmployee, closeAvailability, openDay, clock, advanceClock],
  )

  if (!ready) return <p className="fine-print">Personal wird geladen.</p>

  return <PersonalContext.Provider value={value}>{children}</PersonalContext.Provider>
}
