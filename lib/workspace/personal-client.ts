import type { PersonalState } from "@/lib/personal"
import { isWorkspaceMode } from "@/lib/workspace/client"

type PersonalReply = { source: "live"; state: PersonalState; mailed?: boolean }

async function readPersonal(path: string, init?: RequestInit): Promise<PersonalReply | null> {
  try {
    const response = await fetch(path, {
      credentials: "include",
      headers: { accept: "application/json", ...(init?.body ? { "content-type": "application/json" } : {}) },
      ...init,
    })
    if (!response.ok) return null
    const data = (await response.json()) as PersonalReply
    if (data.source !== "live" || !data.state) return null
    return data
  } catch {
    return null
  }
}

export async function fetchPersonalState(): Promise<PersonalState | null> {
  if (!isWorkspaceMode()) return null
  const data = await readPersonal("/api/personal")
  return data?.state ?? null
}

export async function savePersonalState(path: string, state: PersonalState): Promise<PersonalState | null> {
  if (!isWorkspaceMode()) return state
  const data = await readPersonal(path, { method: "POST", body: JSON.stringify({ state }) })
  return data?.state ?? null
}

export async function removePersonalEmployee(employeeId: string): Promise<PersonalState | null> {
  if (!isWorkspaceMode()) return null
  const data = await readPersonal("/api/personal/employees/remove", {
    method: "POST",
    body: JSON.stringify({ employeeId }),
  })
  return data?.state ?? null
}

export async function invitePersonalEmployee(employeeId: string): Promise<{ state: PersonalState; mailed: boolean } | null> {
  if (!isWorkspaceMode()) return null
  const data = await readPersonal("/api/personal/employees/invite", {
    method: "POST",
    body: JSON.stringify({ employeeId }),
  })
  if (!data) return null
  return { state: data.state, mailed: data.mailed === true }
}

export function persistPathFor(actionType: string): string {
  if (actionType === "restore") return "/api/personal/restore"
  if (actionType === "saveEmployeeSheet" || actionType === "updateEmployee" || actionType === "setSkill" || actionType === "resetEmployee" || actionType === "setAvailabilityDay" || actionType === "addException" || actionType === "removeException") {
    return "/api/personal/employees"
  }
  if (actionType === "setDayRule" || actionType === "saveCondition" || actionType === "removeCondition" || actionType === "setRuleFlags" || actionType === "saveCleaning" || actionType === "removeCleaning") {
    return "/api/personal/rules"
  }
  if (actionType === "saveShift" || actionType === "removeShift" || actionType === "applyProposal" || actionType === "setPlanStatus") {
    return "/api/personal/shifts"
  }
  return "/api/personal/punches"
}
