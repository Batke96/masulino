import { birthdayWindows, twoSlotBirthdayDay, type SeatCorner, type SeatModule, type SeatParty, type SeatPlan, type SeatPlanInput } from "@masulino/contracts";
import { floorTables } from "./floor";

type Mod = SeatModule & { seats: number; key: string };

type Slice = {
  keys: string[];
  modules: SeatModule[];
  tables: number;
  waste: number;
  row: number;
  start: number;
};

const upperOrder = [1, 2, 3, 4, 5, 6];
const lowerOrder = [14, 13, 12, 11, 10, 9, 8, 7];

function lineOf(order: readonly number[]): Mod[] {
  const line: Mod[] = [];
  for (const table of order) {
    const seat = floorTables.find((item) => item.id === table);
    if (!seat) continue;
    line.push({
      table,
      module: 1,
      seats: seat.seats,
      key: moduleKey({ table, module: 1 }),
    });
  }
  return line;
}

const upperLine = lineOf(upperOrder);
const lowerLine = lineOf(lowerOrder);

function moduleKey(module: SeatModule): string {
  return `${String(module.table).padStart(2, "0")}.${module.module}`;
}

function zoneOffset(timeZone: string, utcMillis: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMillis));
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  const hour = value("hour");
  const asUtc = Date.UTC(
    value("year"),
    value("month") - 1,
    value("day"),
    hour === 24 ? 0 : hour,
    value("minute"),
    value("second"),
  );
  return asUtc - utcMillis;
}

function zoned(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): Date {
  let utc = Date.UTC(year, month - 1, day, hour, minute);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const next = Date.UTC(year, month - 1, day, hour, minute) - zoneOffset(timeZone, utc);
    if (next === utc) break;
    utc = next;
  }
  return new Date(utc);
}

/** The day before the service date, 14:30 in the venue timezone. */
export function seatingFreeze(serviceDate: string, timeZone: string): Date {
  const [year, month, day] = serviceDate.split("-").map(Number);
  const prior = new Date(Date.UTC(year!, month! - 1, day! - 1));
  return zoned(prior.getUTCFullYear(), prior.getUTCMonth() + 1, prior.getUTCDate(), 14, 30, timeZone);
}

export function isSeatingFrozen(serviceDate: string, timeZone: string, now: Date): boolean {
  return now.getTime() >= seatingFreeze(serviceDate, timeZone).getTime();
}

/** Local clock on the service date, plus a visit length. Returns UTC instants. */
export function visitInterval(
  serviceDate: string,
  localTime: string,
  minutes: number,
  timeZone: string,
): { start: string; end: string } | null {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(serviceDate);
  const clock = /^(\d{1,2}):(\d{2})/.exec(localTime.trim());
  if (!date || !clock) return null;
  const start = zoned(Number(date[1]), Number(date[2]), Number(date[3]), Number(clock[1]), Number(clock[2]), timeZone);
  return { start: start.toISOString(), end: new Date(start.getTime() + minutes * 60_000).toISOString() };
}

function slices(lines: Mod[][], need: number, blocked: Set<string>, tableLimit: Set<number> | null, wrap: boolean): Slice[] {
  const found: Slice[] = [];
  const push = (line: Mod[], row: number, indexes: number[]) => {
    if (indexes.length === 0) return;
    const picked = indexes.map((index) => line[index]!);
    if (picked.some((mod) => blocked.has(mod.key))) return;
    if (tableLimit && picked.some((mod) => !tableLimit.has(mod.table))) return;
    const seats = picked.reduce((sum, mod) => sum + mod.seats, 0);
    if (seats < need) return;
    const tables = new Set(picked.map((mod) => mod.table));
    found.push({
      keys: picked.map((mod) => mod.key),
      modules: picked.map((mod) => ({ table: mod.table, module: mod.module })),
      tables: tables.size,
      waste: seats - need,
      row,
      start: indexes[0]!,
    });
  };
  lines.forEach((line, row) => {
    for (let start = 0; start < line.length; start += 1) {
      if (blocked.has(line[start]!.key)) continue;
      if (tableLimit && !tableLimit.has(line[start]!.table)) continue;
      let seats = 0;
      for (let end = start; end < line.length; end += 1) {
        const mod = line[end]!;
        if (blocked.has(mod.key) || (tableLimit && !tableLimit.has(mod.table))) break;
        seats += mod.seats;
        if (seats >= need) {
          push(line, row, Array.from({ length: end - start + 1 }, (_, offset) => start + offset));
          break;
        }
      }
    }
    if (!wrap) return;
    for (let start = 1; start < line.length; start += 1) {
      const indexes: number[] = [];
      let seats = 0;
      let broken = false;
      for (let cursor = start; cursor < line.length; cursor += 1) {
        const mod = line[cursor]!;
        if (blocked.has(mod.key) || (tableLimit && !tableLimit.has(mod.table))) {
          broken = true;
          break;
        }
        indexes.push(cursor);
        seats += mod.seats;
      }
      if (broken || seats >= need) continue;
      for (let end = 0; end < start; end += 1) {
        const mod = line[end]!;
        if (blocked.has(mod.key) || (tableLimit && !tableLimit.has(mod.table))) break;
        indexes.push(end);
        seats += mod.seats;
        if (seats >= need) {
          push(line, row, indexes);
          break;
        }
      }
    }
  });
  found.sort((left, right) =>
    left.tables - right.tables || left.waste - right.waste || left.row - right.row || left.start - right.start || left.keys[0]!.localeCompare(right.keys[0]!),
  );
  return found;
}

function largestFree(blocked: Set<string>): number {
  let best = 0;
  for (const line of [upperLine, lowerLine]) {
    let run = 0;
    for (const mod of line) {
      if (blocked.has(mod.key)) {
        best = Math.max(best, run);
        run = 0;
      } else {
        run += mod.seats;
      }
    }
    best = Math.max(best, run);
  }
  return best;
}

type OpenParty = { id: string; seatKey: string; children: number; tableLimit: Set<number> | null };

function seatKeyOf(party: { id: string; seatKey?: string }): string {
  return party.seatKey ?? party.id;
}

function signature(parties: OpenParty[], chosen: Array<Slice | null>): string {
  return parties
    .map((party, index) => ({ id: party.seatKey, keys: chosen[index]?.keys ?? [] }))
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((party) => `${party.id}:${party.keys.join(",")}`)
    .join("|");
}

function reuseOf(slice: Slice, discouraged: Set<number>): number {
  if (discouraged.size === 0) return 0;
  return new Set(slice.modules.filter((module) => discouraged.has(module.table)).map((module) => module.table)).size;
}

function solve(
  parties: OpenParty[],
  blocked: Set<string>,
  lines: Mod[][],
  wrap: boolean,
  stopAtFirst: boolean,
  discouraged: Set<number> = new Set(),
): {
  assignments: Map<string, SeatModule[]>;
  unplaced: string[];
} {
  const raw = parties.map((party) => slices(lines, party.children, blocked, party.tableLimit, wrap));
  const options = raw.map((found) =>
    discouraged.size === 0
      ? found
      : [...found].sort(
          (left, right) =>
            reuseOf(left, discouraged) - reuseOf(right, discouraged) ||
            left.tables - right.tables ||
            left.waste - right.waste ||
            left.row - right.row ||
            left.start - right.start ||
            left.keys[0]!.localeCompare(right.keys[0]!),
        ),
  );
  const order = parties
    .map((party, index) => ({
      index,
      children: party.children,
      id: party.id,
      seatKey: party.seatKey,
      minTables: raw[index]?.[0]?.tables ?? 99,
      minWaste: raw[index]?.[0]?.waste ?? 99,
    }))
    .sort((left, right) => right.children - left.children || left.seatKey.localeCompare(right.seatKey));
  const chosen: Array<Slice | null> = parties.map(() => null);
  let best: { unplaced: number; reuse: number; groups: number; waste: number; free: number; signature: string; chosen: Array<Slice | null> } | null = null;
  let nodes = 0;

  const consider = (unplaced: number, reuse: number, groups: number, waste: number) => {
    const occupied = new Set(blocked);
    for (const slice of chosen) {
      if (!slice) continue;
      for (const key of slice.keys) occupied.add(key);
    }
    const score = {
      unplaced,
      reuse,
      groups,
      waste,
      free: largestFree(occupied),
      signature: signature(parties, chosen),
      chosen: chosen.map((slice) => slice),
    };
    if (
      !best ||
      score.unplaced < best.unplaced ||
      (score.unplaced === best.unplaced && score.reuse < best.reuse) ||
      (score.unplaced === best.unplaced && score.reuse === best.reuse && score.groups < best.groups) ||
      (score.unplaced === best.unplaced && score.reuse === best.reuse && score.groups === best.groups && score.waste < best.waste) ||
      (score.unplaced === best.unplaced && score.reuse === best.reuse && score.groups === best.groups && score.waste === best.waste && score.free > best.free) ||
      (score.unplaced === best.unplaced &&
        score.reuse === best.reuse &&
        score.groups === best.groups &&
        score.waste === best.waste &&
        score.free === best.free &&
        score.signature < best.signature)
    ) {
      best = score;
    }
  };

  const walk = (step: number, reuse: number, groups: number, waste: number, unplaced: number) => {
    nodes += 1;
    if (nodes > 80_000) return;
    if (best && unplaced > best.unplaced) return;
    if (best && unplaced === best.unplaced && reuse > best.reuse) return;
    if (step === order.length) {
      consider(unplaced, reuse, groups, waste);
      return;
    }
    const partyIndex = order[step]!.index;
    const partyOptions = options[partyIndex] ?? [];
    const remaining = order.slice(step);
    if (best && best.unplaced === 0 && unplaced === 0 && reuse === best.reuse) {
      const minGroups = groups + remaining.reduce((sum, item) => sum + item.minTables, 0);
      if (minGroups > best.groups) return;
      if (minGroups === best.groups) {
        const minWaste = waste + remaining.reduce((sum, item) => sum + item.minWaste, 0);
        if (minWaste > best.waste) return;
      }
    }
    let placedOne = false;
    for (const option of partyOptions) {
      if (option.keys.some((key) => chosen.some((slice) => slice?.keys.includes(key)))) continue;
      chosen[partyIndex] = option;
      placedOne = true;
      walk(step + 1, reuse + reuseOf(option, discouraged), groups + option.tables, waste + option.waste, unplaced);
      chosen[partyIndex] = null;
      if (stopAtFirst && best && best.unplaced === 0) return;
    }
    if (!placedOne) {
      chosen[partyIndex] = null;
      walk(step + 1, reuse, groups, waste, unplaced + 1);
    }
  };

  walk(0, 0, 0, 0, 0);
  const assignments = new Map<string, SeatModule[]>();
  const unplaced: string[] = [];
  parties.forEach((party, index) => {
    const slice = best?.chosen[index] ?? null;
    if (!slice) unplaced.push(party.id);
    else assignments.set(party.id, slice.modules);
  });
  return { assignments, unplaced };
}

function cornerLines(corner: SeatCorner | "both"): { lines: Mod[][]; wrap: boolean } {
  if (corner === "T6–T7") return { lines: [upperLine.concat([...lowerLine].reverse())], wrap: false };
  if (corner === "T1–T14") return { lines: [[...upperLine].reverse().concat(lowerLine)], wrap: false };
  return { lines: [upperLine.concat([...lowerLine].reverse())], wrap: true };
}

function smallestCorner(parties: OpenParty[], blocked: Set<string>, discouraged: Set<number>): SeatCorner[] {
  const attempts: Array<{ corners: SeatCorner[]; line: SeatCorner | "both" }> = [
    { corners: ["T6–T7"], line: "T6–T7" },
    { corners: ["T1–T14"], line: "T1–T14" },
    { corners: ["T6–T7", "T1–T14"], line: "both" },
  ];
  for (const attempt of attempts) {
    const { lines, wrap } = cornerLines(attempt.line);
    const result = solve(parties, blocked, lines, wrap, true, discouraged);
    if (result.unplaced.length === 0) return attempt.corners;
  }
  return [];
}

function slotBounds(serviceDate: string, timeZone: string): Array<{ start: number; end: number }> | null {
  if (!twoSlotBirthdayDay(serviceDate)) return null;
  const [year, month, day] = serviceDate.split("-").map(Number);
  return birthdayWindows(serviceDate).map((window) => {
    const [startHour, startMinute] = window.start.split(":").map(Number);
    const [endHour, endMinute] = window.end.split(":").map(Number);
    return {
      start: zoned(year!, month!, day!, startHour!, startMinute!, timeZone).getTime(),
      end: zoned(year!, month!, day!, endHour!, endMinute!, timeZone).getTime(),
    };
  });
}

function slotOf(party: TimedParty, windows: Array<{ start: number; end: number }>): number | null {
  let slot: number | null = null;
  let bestOverlap = 0;
  for (let index = 0; index < windows.length; index += 1) {
    const window = windows[index]!;
    const overlap = Math.min(party.endMs, window.end) - Math.max(party.startMs, window.start);
    if (overlap <= bestOverlap) continue;
    bestOverlap = overlap;
    slot = index;
  }
  return slot;
}

function discouragedTables(
  group: TimedParty[],
  parties: TimedParty[],
  assignments: Map<string, SeatModule[]>,
  windows: Array<{ start: number; end: number }> | null,
): Set<number> {
  const discouraged = new Set<number>();
  if (!windows || windows.length < 2) return discouraged;
  const slots = new Set(group.map((party) => slotOf(party, windows)).filter((slot): slot is number => slot !== null));
  if (slots.size === 0) return discouraged;
  const ids = new Set(group.map((party) => party.id));
  for (const party of parties) {
    if (ids.has(party.id)) continue;
    const slot = slotOf(party, windows);
    if (slot === null || slots.has(slot)) continue;
    const modules = assignments.get(party.id) ?? party.modules;
    for (const module of modules) discouraged.add(module.table);
  }
  return discouraged;
}

type TimedParty = SeatParty & { startMs: number; endMs: number };

function clusters(parties: TimedParty[]): TimedParty[][] {
  const sorted = [...parties].sort((left, right) => left.startMs - right.startMs || seatKeyOf(left).localeCompare(seatKeyOf(right)));
  const groups: TimedParty[][] = [];
  let current: TimedParty[] = [];
  let end = Number.NEGATIVE_INFINITY;
  for (const party of sorted) {
    if (current.length > 0 && party.startMs >= end) {
      groups.push(current);
      current = [];
      end = Number.NEGATIVE_INFINITY;
    }
    current.push(party);
    end = Math.max(end, party.endMs);
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

export function planSeating(input: SeatPlanInput): SeatPlan {
  const frozen = isSeatingFrozen(input.serviceDate, input.timeZone, new Date(input.now));
  const timed: TimedParty[] = input.parties.map((party) => ({
    ...party,
    startMs: new Date(party.start).getTime(),
    endMs: new Date(party.end).getTime(),
  }));
  const assignments = new Map<string, SeatModule[]>();
  const unplaced: string[] = [];
  const suggestions: SeatCorner[] = [];
  const windows = slotBounds(input.serviceDate, input.timeZone);

  for (const group of clusters(timed)) {
    const blocked = new Set<string>();
    const revise: OpenParty[] = [];
    const fresh: OpenParty[] = [];
    for (const party of group) {
      const keep = frozen && party.modules.length > 0 && !party.revise;
      if (keep) {
        for (const module of party.modules) blocked.add(moduleKey(module));
        assignments.set(party.id, party.modules);
        continue;
      }
      const limit = frozen && party.revise && party.modules.length > 0
        ? new Set(party.modules.map((module) => module.table))
        : null;
      const open = { id: party.id, seatKey: seatKeyOf(party), children: party.children, tableLimit: limit };
      if (limit) revise.push(open);
      else fresh.push(open);
    }
    const discouraged = discouragedTables(group, timed, assignments, windows);
    revise.sort((left, right) => right.children - left.children || left.seatKey.localeCompare(right.seatKey));
    for (const party of revise) {
      const result = solve([party], blocked, [upperLine, lowerLine], false, false, discouraged);
      const modules = result.assignments.get(party.id);
      if (!modules) {
        unplaced.push(party.id);
        continue;
      }
      assignments.set(party.id, modules);
      for (const module of modules) blocked.add(moduleKey(module));
    }
    const placed = solve(fresh, blocked, [upperLine, lowerLine], false, false, discouraged);
    for (const [id, modules] of placed.assignments) {
      assignments.set(id, modules);
      for (const module of modules) blocked.add(moduleKey(module));
    }
    unplaced.push(...placed.unplaced);
    const missed = fresh.filter((party) => placed.unplaced.includes(party.id));
    if (missed.length > 0) {
      for (const corner of smallestCorner(missed, blocked, discouraged)) {
        if (!suggestions.includes(corner)) suggestions.push(corner);
      }
    }
  }

  return {
    assignments: [...assignments].map(([id, modules]) => ({ id, modules })),
    suggestions,
    unplaced,
  };
}
