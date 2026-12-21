import { formatRange, formatTime } from "./time";
import { nextId, weekdayKeyOf } from "./rules";
import {
  NOON,
  exceptionLabels,
  weekdayKeys,
  type Availability,
  type AvailabilityDay,
  type AvailabilityException,
  type Employee,
  type ExceptionKind,
  type WeekdayKey,
} from "./types";

export function emptyAvailability(): Availability {
  const day = (): AvailabilityDay => ({ available: false, from: 10 * 60, to: 19 * 60 });
  return { mo: day(), di: day(), mi: day(), do: day(), fr: day(), sa: day(), so: day() };
}

export function defaultAvailability(): Availability {
  const day = (): AvailabilityDay => ({ available: true, from: 8 * 60, to: 20 * 60 });
  return { mo: day(), di: day(), mi: day(), do: day(), fr: day(), sa: day(), so: day() };
}

export function newEmployeeDraft(existing: readonly { id: string }[]): { employee: Employee; availability: Availability } {
  return {
    employee: {
      id: nextId("emp", existing),
      name: "",
      email: "",
      role: "mitarbeiter",
      targetHours: 0,
      maxHours: 40,
      priority: "standard",
      skills: { kasse: false, reinigung: false, oeffnung: false, stosszeit: false },
      principalId: null,
      invited: false,
    },
    availability: defaultAvailability(),
  };
}

export function makeAvailability(entries: Partial<Record<WeekdayKey, [number, number]>>): Availability {
  const result = emptyAvailability();
  for (const key of weekdayKeys) {
    const entry = entries[key];
    if (entry) result[key] = { available: true, from: entry[0], to: entry[1] };
  }
  return result;
}

export function exceptionBlocks(kind: ExceptionKind): [number, number] | null {
  if (kind === "zusatz") return null;
  if (kind === "vormittags") return [0, NOON];
  if (kind === "nachmittags") return [NOON, 24 * 60];
  return [0, 24 * 60];
}

function extraCovers(item: AvailabilityException, date: string, start: number, end: number): boolean {
  if (item.kind !== "zusatz") return false;
  const weekday = weekdayKeyOf(date);
  const days = item.weekdays && item.weekdays.length > 0 ? item.weekdays : weekdayKeys;
  if (!days.includes(weekday)) return false;
  const from = item.from ?? 8 * 60;
  const to = item.to ?? 20 * 60;
  return start >= from && end <= to;
}

export function exceptionsOn(
  exceptions: readonly AvailabilityException[],
  employeeId: string,
  date: string,
): AvailabilityException[] {
  return exceptions.filter(
    (item) => item.employeeId === employeeId && item.startDate <= date && date <= item.endDate,
  );
}

export type AvailabilityCheck = { ok: true } | { ok: false; reason: string };

export function checkAvailability(
  availability: Availability | undefined,
  exceptions: readonly AvailabilityException[],
  employeeId: string,
  date: string,
  start: number,
  end: number,
): AvailabilityCheck {
  const onDay = exceptionsOn(exceptions, employeeId, date);
  for (const item of onDay) {
    const block = exceptionBlocks(item.kind);
    if (!block) continue;
    const [from, to] = block;
    if (start < to && end > from) {
      return { ok: false, reason: `${exceptionLabels[item.kind]} (Ausnahme eingetragen)` };
    }
  }
  const day = availability?.[weekdayKeyOf(date)];
  if (day?.available && start >= day.from && end <= day.to) return { ok: true };
  if (onDay.some((item) => extraCovers(item, date, start, end))) return { ok: true };
  if (!day || !day.available) return { ok: false, reason: "an diesem Wochentag nicht als verfügbar hinterlegt" };
  return { ok: false, reason: `außerhalb der regelmäßigen Verfügbarkeit (${formatRange(day.from, day.to)})` };
}

export function normalizeAvailabilityDay(day: AvailabilityDay): AvailabilityDay {
  const from = Math.max(0, Math.min(23 * 60, day.from));
  const to = Math.max(from + 60, Math.min(24 * 60, day.to));
  return { available: day.available, from, to };
}

export function availabilityTileLabel(day: AvailabilityDay): [string, string] | null {
  if (!day.available) return null;
  return [formatTime(day.from), formatTime(day.to)];
}
