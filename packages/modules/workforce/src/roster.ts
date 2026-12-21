import { AppError } from "@masulino/contracts";
import { insertAudit, requirePermission, type ActorContext } from "@masulino/core";
import { rows, withTenant, type Tx } from "@masulino/database";
import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { requireModule } from "./db";

const weekdayKeys = ["mo", "di", "mi", "do", "fr", "sa", "so"] as const;
const dayKeys = [...weekdayKeys, "feiertag", "ferien"] as const;
const roles = ["mitarbeiter", "schichtleiter", "leitung", "reinigungskraft"] as const;
const priorities = ["bedarf", "standard", "bevorzugt"] as const;
const skillKeys = ["kasse", "reinigung", "oeffnung", "stosszeit"] as const;
const exceptionKinds = ["ganztags", "vormittags", "nachmittags", "urlaub", "zusatz"] as const;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type WeekdayKey = (typeof weekdayKeys)[number];
type DayKey = (typeof dayKeys)[number];

export type RosterEmployee = {
  id: string;
  name: string;
  email: string;
  role: (typeof roles)[number];
  targetHours: number;
  maxHours: number;
  priority: (typeof priorities)[number];
  skills: Record<(typeof skillKeys)[number], boolean>;
  principalId: string | null;
  invited: boolean;
};

export type RosterAvailabilityDay = { available: boolean; from: number; to: number };
export type RosterAvailability = Record<WeekdayKey, RosterAvailabilityDay>;

export type RosterException = {
  id: string;
  employeeId: string;
  startDate: string;
  endDate: string;
  kind: (typeof exceptionKinds)[number];
  weekdays?: WeekdayKey[];
  from?: number;
  to?: number;
};

export type RosterRules = {
  days: Record<DayKey, { min: number; max: number; leadRole: "none" | "schichtleiter" | "leitung"; requireKasse: boolean; requireReinigung: boolean }>;
  conditions: Array<{ id: string; day: DayKey; fromGuests: number; extra: number; from?: number; to?: number }>;
  autoSpecialOpenings: boolean;
  holidayRuleFirst: boolean;
  specialOpeningLead: number;
  cleaning: Array<{ id: string; label: string; days: WeekdayKey[]; start: number; end: number; enabled: boolean }>;
};

export type RosterShift = {
  id: string;
  employeeId: string;
  date: string;
  start: number;
  end: number;
  kind: "service" | "cleaning";
  origin: "manuell" | "vorschlag" | "reinigung" | "vorlage";
  note?: string;
};

export type RosterState = {
  employees: RosterEmployee[];
  availability: Record<string, RosterAvailability>;
  exceptions: RosterException[];
  rules: RosterRules;
  plans: Record<string, { shifts: RosterShift[]; status: "entwurf" | "veroeffentlicht" }>;
  punches: Array<{ id: string; employeeId: string; date: string; start: number; end: number | null }>;
  corrections: Array<{
    id: string;
    punchId: string;
    employeeId: string;
    field: "start" | "end";
    from: number | null;
    to: number;
    reason: string;
    status: "offen" | "genehmigt" | "abgelehnt";
  }>;
};

function rule(min: number, max: number, leadRole: "none" | "schichtleiter" | "leitung") {
  return { min, max, leadRole, requireKasse: true, requireReinigung: true };
}

export function defaultRosterRules(): RosterRules {
  return {
    days: {
      mo: rule(1, 3, "none"),
      di: rule(1, 3, "none"),
      mi: rule(2, 4, "none"),
      do: rule(2, 4, "none"),
      fr: rule(2, 4, "schichtleiter"),
      sa: rule(3, 5, "schichtleiter"),
      so: rule(3, 5, "schichtleiter"),
      feiertag: rule(3, 5, "schichtleiter"),
      ferien: rule(3, 5, "schichtleiter"),
    },
    conditions: [
      { id: "cond-sa", day: "sa", fromGuests: 100, extra: 1, from: 11 * 60, to: 15 * 60 },
      { id: "cond-so", day: "so", fromGuests: 90, extra: 1 },
    ],
    autoSpecialOpenings: true,
    holidayRuleFirst: true,
    specialOpeningLead: 15,
    cleaning: [
      { id: "clean-sanitaer", label: "Sanitärreinigung vor Öffnung", days: ["mo", "di", "mi", "do", "fr"], start: 8 * 60 + 30, end: 10 * 60, enabled: true },
    ],
  };
}

export function emptyRosterState(): RosterState {
  return {
    employees: [],
    availability: {},
    exceptions: [],
    rules: defaultRosterRules(),
    plans: {},
    punches: [],
    corrections: [],
  };
}

function isUuid(value: string): boolean {
  return uuidPattern.test(value);
}

function asDate(value: Date | string): string {
  if (typeof value === "string") return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

function requireUuid(value: string, field: string): void {
  if (!isUuid(value)) throw new AppError("validation", field);
}

function remapId(value: string, map: Map<string, string>): string {
  const existing = map.get(value);
  if (existing) return existing;
  const next = isUuid(value) ? value : randomUUID();
  map.set(value, next);
  return next;
}

export function remapRosterIds(state: RosterState): RosterState {
  const employees = new Map<string, string>();
  const exceptions = new Map<string, string>();
  const shifts = new Map<string, string>();
  const punches = new Map<string, string>();
  const corrections = new Map<string, string>();
  const nextEmployees = state.employees.map((employee) => ({ ...employee, id: remapId(employee.id, employees) }));
  const availability: RosterState["availability"] = {};
  for (const employee of state.employees) {
    availability[remapId(employee.id, employees)] = state.availability[employee.id] ?? emptyAvailability();
  }
  return {
    employees: nextEmployees,
    availability,
    exceptions: state.exceptions.map((item) => ({
      ...item,
      id: remapId(item.id, exceptions),
      employeeId: remapId(item.employeeId, employees),
    })),
    rules: state.rules,
    plans: Object.fromEntries(
      Object.entries(state.plans).map(([weekId, plan]) => [
        weekId,
        {
          ...plan,
          shifts: plan.shifts.map((shift) => ({
            ...shift,
            id: remapId(shift.id, shifts),
            employeeId: remapId(shift.employeeId, employees),
          })),
        },
      ]),
    ),
    punches: state.punches.map((punch) => ({
      ...punch,
      id: remapId(punch.id, punches),
      employeeId: remapId(punch.employeeId, employees),
    })),
    corrections: state.corrections.map((correction) => ({
      ...correction,
      id: remapId(correction.id, corrections),
      punchId: remapId(correction.punchId, punches),
      employeeId: remapId(correction.employeeId, employees),
    })),
  };
}

function skillsOf(value: unknown): RosterEmployee["skills"] {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    kasse: record.kasse === true,
    reinigung: record.reinigung === true,
    oeffnung: record.oeffnung === true,
    stosszeit: record.stosszeit === true,
  };
}

function emptyAvailability(): RosterAvailability {
  const day = (): RosterAvailabilityDay => ({ available: true, from: 8 * 60, to: 20 * 60 });
  return { mo: day(), di: day(), mi: day(), do: day(), fr: day(), sa: day(), so: day() };
}

async function readState(tx: Tx, locationId: string): Promise<RosterState> {
  const employees = await rows<{
    id: string;
    name: string;
    email: string | null;
    role: RosterEmployee["role"];
    target_hours: number;
    max_hours: number;
    priority: RosterEmployee["priority"];
    skills: unknown;
    principal_id: string | null;
    invited: boolean;
  }>(
    tx,
    sql`
      select e.id, e.name, e.email, e.role, e.target_hours, e.max_hours, e.priority, e.skills, e.principal_id,
        exists (
          select 1 from staff_invitations i
          where i.employee_id = e.id and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
        ) as invited
      from workforce_employees e
      where e.location_id = ${locationId} and e.status = 'active'
      order by e.name, e.id
    `,
  );
  const availabilityRows = await rows<{
    employee_id: string;
    weekday: WeekdayKey;
    available: boolean;
    from_minute: number;
    to_minute: number;
  }>(
    tx,
    sql`
      select a.employee_id, a.weekday, a.available, a.from_minute, a.to_minute
      from workforce_employee_availability a
      join workforce_employees e on e.id = a.employee_id
      where e.location_id = ${locationId} and e.status = 'active'
    `,
  );
  const exceptionRows = await rows<{
    id: string;
    employee_id: string;
    start_date: Date | string;
    end_date: Date | string;
    kind: RosterException["kind"];
    weekdays: string[] | null;
    from_minute: number | null;
    to_minute: number | null;
  }>(
    tx,
    sql`
      select x.id, x.employee_id, x.start_date, x.end_date, x.kind, x.weekdays, x.from_minute, x.to_minute
      from workforce_employee_exceptions x
      join workforce_employees e on e.id = x.employee_id
      where e.location_id = ${locationId} and e.status = 'active'
      order by x.start_date, x.id
    `,
  );
  const ruleRows = await rows<{ rules: RosterRules }>(
    tx,
    sql`select rules from workforce_roster_rules where location_id = ${locationId}`,
  );
  const planRows = await rows<{ id: string; week_id: string; status: "entwurf" | "veroeffentlicht" }>(
    tx,
    sql`select id, week_id, status from workforce_roster_plans where location_id = ${locationId}`,
  );
  const shiftRows = await rows<{
    id: string;
    plan_id: string;
    employee_id: string;
    local_date: Date | string;
    start_minute: number;
    end_minute: number;
    kind: RosterShift["kind"];
    origin: RosterShift["origin"];
    note: string | null;
  }>(
    tx,
    sql`
      select s.id, s.plan_id, s.employee_id, s.local_date, s.start_minute, s.end_minute, s.kind, s.origin, s.note
      from workforce_roster_shifts s
      join workforce_roster_plans p on p.id = s.plan_id
      join workforce_employees e on e.id = s.employee_id
      where p.location_id = ${locationId} and e.status = 'active'
      order by s.local_date, s.start_minute, s.id
    `,
  );
  const punchRows = await rows<{
    id: string;
    employee_id: string;
    local_date: Date | string;
    start_minute: number;
    end_minute: number | null;
  }>(
    tx,
    sql`
      select id, employee_id, local_date, start_minute, end_minute
      from workforce_roster_punches
      where location_id = ${locationId}
      order by local_date, start_minute, id
    `,
  );
  const correctionRows = await rows<{
    id: string;
    punch_id: string;
    employee_id: string;
    field: "start" | "end";
    from_minute: number | null;
    to_minute: number;
    reason: string;
    status: "offen" | "genehmigt" | "abgelehnt";
  }>(
    tx,
    sql`
      select c.id, c.punch_id, c.employee_id, c.field, c.from_minute, c.to_minute, c.reason, c.status
      from workforce_roster_corrections c
      join workforce_roster_punches p on p.id = c.punch_id
      where p.location_id = ${locationId}
      order by c.created_at, c.id
    `,
  );

  const availability: Record<string, RosterAvailability> = {};
  for (const employee of employees) availability[employee.id] = emptyAvailability();
  for (const row of availabilityRows) {
    const current = availability[row.employee_id] ?? emptyAvailability();
    current[row.weekday] = { available: row.available, from: row.from_minute, to: row.to_minute };
    availability[row.employee_id] = current;
  }

  const plans: RosterState["plans"] = {};
  const planWeek = new Map(planRows.map((row) => [row.id, row.week_id]));
  for (const row of planRows) plans[row.week_id] = { shifts: [], status: row.status };
  for (const row of shiftRows) {
    const weekId = planWeek.get(row.plan_id);
    if (!weekId) continue;
    const plan = plans[weekId] ?? { shifts: [], status: "entwurf" as const };
    plan.shifts.push({
      id: row.id,
      employeeId: row.employee_id,
      date: asDate(row.local_date),
      start: row.start_minute,
      end: row.end_minute,
      kind: row.kind,
      origin: row.origin,
      ...(row.note ? { note: row.note } : {}),
    });
    plans[weekId] = plan;
  }

  return {
    employees: employees.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email ?? "",
      role: row.role,
      targetHours: row.target_hours,
      maxHours: row.max_hours,
      priority: row.priority,
      skills: skillsOf(row.skills),
      principalId: row.principal_id,
      invited: row.invited,
    })),
    availability,
    exceptions: exceptionRows.map((row) => ({
      id: row.id,
      employeeId: row.employee_id,
      startDate: asDate(row.start_date),
      endDate: asDate(row.end_date),
      kind: row.kind,
      ...(row.kind === "zusatz"
        ? {
            weekdays: (row.weekdays ?? []).filter((day): day is WeekdayKey => (weekdayKeys as readonly string[]).includes(day)),
            from: row.from_minute ?? 8 * 60,
            to: row.to_minute ?? 20 * 60,
          }
        : {}),
    })),
    rules: {
      ...defaultRosterRules(),
      ...(ruleRows[0]?.rules ?? {}),
      days: { ...defaultRosterRules().days, ...(ruleRows[0]?.rules.days ?? {}) },
    },
    plans,
    punches: punchRows.map((row) => ({
      id: row.id,
      employeeId: row.employee_id,
      date: asDate(row.local_date),
      start: row.start_minute,
      end: row.end_minute,
    })),
    corrections: correctionRows.map((row) => ({
      id: row.id,
      punchId: row.punch_id,
      employeeId: row.employee_id,
      field: row.field,
      from: row.from_minute,
      to: row.to_minute,
      reason: row.reason,
      status: row.status,
    })),
  };
}

function assertState(state: RosterState): void {
  if (!state || !Array.isArray(state.employees) || !state.rules) throw new AppError("validation", "state");
  for (const employee of state.employees) {
    requireUuid(employee.id, "employee");
    const name = employee.name.trim();
    if (name.length < 1 || name.length > 120) throw new AppError("validation", "name");
    if (!(roles as readonly string[]).includes(employee.role)) throw new AppError("validation", "role");
    if (!(priorities as readonly string[]).includes(employee.priority)) throw new AppError("validation", "priority");
    if (!Number.isInteger(employee.targetHours) || !Number.isInteger(employee.maxHours)) throw new AppError("validation", "hours");
    if (employee.maxHours < 1 || employee.targetHours < 0 || employee.targetHours > employee.maxHours) {
      throw new AppError("validation", "hours");
    }
    const email = employee.email.trim().toLowerCase();
    if (email && (!email.includes("@") || email.length > 200)) throw new AppError("validation", "email");
  }
}

async function writeState(tx: Tx, tenantId: string, locationId: string, state: RosterState): Promise<void> {
  assertState(state);
  const keep = new Set(state.employees.map((employee) => employee.id));
  const existing = await rows<{ id: string }>(
    tx,
    sql`select id from workforce_employees where location_id = ${locationId} and status = 'active'`,
  );
  for (const row of existing) {
    if (keep.has(row.id)) continue;
    await tx.execute(sql`delete from workforce_roster_shifts where employee_id = ${row.id}`);
    await tx.execute(sql`delete from workforce_employee_exceptions where employee_id = ${row.id}`);
    await tx.execute(sql`delete from workforce_employee_availability where employee_id = ${row.id}`);
    await tx.execute(sql`
      update workforce_employees
      set status = 'removed', updated_at = now()
      where id = ${row.id}
    `);
  }

  for (const employee of state.employees) {
    const email = employee.email.trim().toLowerCase() || null;
    await tx.execute(sql`
      insert into workforce_employees (
        id, tenant_id, location_id, name, email, role, target_hours, max_hours, priority, skills, principal_id, status
      ) values (
        ${employee.id}, ${tenantId}, ${locationId}, ${employee.name.trim()}, ${email}, ${employee.role},
        ${employee.targetHours}, ${employee.maxHours}, ${employee.priority}, ${JSON.stringify(employee.skills)}::jsonb,
        ${employee.principalId}, 'active'
      )
      on conflict (id) do update set
        name = excluded.name,
        email = excluded.email,
        role = excluded.role,
        target_hours = excluded.target_hours,
        max_hours = excluded.max_hours,
        priority = excluded.priority,
        skills = excluded.skills,
        principal_id = coalesce(workforce_employees.principal_id, excluded.principal_id),
        status = 'active',
        updated_at = now()
    `);
    const availability = state.availability[employee.id] ?? emptyAvailability();
    for (const weekday of weekdayKeys) {
      const day = availability[weekday] ?? { available: true, from: 8 * 60, to: 20 * 60 };
      await tx.execute(sql`
        insert into workforce_employee_availability (
          tenant_id, employee_id, weekday, available, from_minute, to_minute
        ) values (
          ${tenantId}, ${employee.id}, ${weekday}, ${day.available}, ${day.from}, ${day.to}
        )
        on conflict (employee_id, weekday) do update set
          available = excluded.available,
          from_minute = excluded.from_minute,
          to_minute = excluded.to_minute
      `);
    }
  }

  for (const employee of state.employees) {
    await tx.execute(sql`delete from workforce_employee_exceptions where employee_id = ${employee.id}`);
  }
  for (const item of state.exceptions) {
    requireUuid(item.id, "exception");
    requireUuid(item.employeeId, "employee");
    if (!keep.has(item.employeeId)) continue;
    if (!(exceptionKinds as readonly string[]).includes(item.kind)) throw new AppError("validation", "exception");
    const weekdays = item.kind === "zusatz" ? item.weekdays ?? [...weekdayKeys] : null;
    if (weekdays) {
      if (weekdays.length < 1) throw new AppError("validation", "exception");
      for (const day of weekdays) {
        if (!(weekdayKeys as readonly string[]).includes(day)) throw new AppError("validation", "exception");
      }
    }
    const weekdaySql = weekdays
      ? sql`ARRAY[${sql.join(weekdays.map((day) => sql`${day}`), sql`, `)}]::text[]`
      : sql`NULL`;
    await tx.execute(sql`
      insert into workforce_employee_exceptions (
        id, tenant_id, employee_id, start_date, end_date, kind, weekdays, from_minute, to_minute
      ) values (
        ${item.id}, ${tenantId}, ${item.employeeId}, ${item.startDate}, ${item.endDate}, ${item.kind},
        ${weekdaySql}, ${item.kind === "zusatz" ? item.from ?? 8 * 60 : null}, ${item.kind === "zusatz" ? item.to ?? 20 * 60 : null}
      )
    `);
  }

  await tx.execute(sql`
    insert into workforce_roster_rules (tenant_id, location_id, rules)
    values (${tenantId}, ${locationId}, ${JSON.stringify(state.rules)}::jsonb)
    on conflict (tenant_id, location_id) do update set rules = excluded.rules, updated_at = now()
  `);

  const existingPlans = await rows<{ id: string; week_id: string }>(
    tx,
    sql`select id, week_id from workforce_roster_plans where location_id = ${locationId}`,
  );
  const planIds = new Map(existingPlans.map((row) => [row.week_id, row.id]));
  for (const [weekId, plan] of Object.entries(state.plans)) {
    let planId = planIds.get(weekId);
    if (!planId) {
      const inserted = await rows<{ id: string }>(
        tx,
        sql`
          insert into workforce_roster_plans (tenant_id, location_id, week_id, status)
          values (${tenantId}, ${locationId}, ${weekId}, ${plan.status})
          returning id
        `,
      );
      planId = inserted[0]?.id;
      if (!planId) throw new AppError("conflict", "plan");
      planIds.set(weekId, planId);
    } else {
      await tx.execute(sql`
        update workforce_roster_plans set status = ${plan.status}, updated_at = now() where id = ${planId}
      `);
    }
    await tx.execute(sql`delete from workforce_roster_shifts where plan_id = ${planId}`);
    for (const shift of plan.shifts) {
      requireUuid(shift.id, "shift");
      requireUuid(shift.employeeId, "employee");
      if (!keep.has(shift.employeeId)) continue;
      await tx.execute(sql`
        insert into workforce_roster_shifts (
          id, tenant_id, plan_id, employee_id, local_date, start_minute, end_minute, kind, origin, note
        ) values (
          ${shift.id}, ${tenantId}, ${planId}, ${shift.employeeId}, ${shift.date},
          ${shift.start}, ${shift.end}, ${shift.kind}, ${shift.origin}, ${shift.note ?? null}
        )
      `);
    }
  }

  for (const punch of state.punches) {
    requireUuid(punch.id, "punch");
    requireUuid(punch.employeeId, "employee");
    await tx.execute(sql`
      insert into workforce_roster_punches (
        id, tenant_id, location_id, employee_id, local_date, start_minute, end_minute
      ) values (
        ${punch.id}, ${tenantId}, ${locationId}, ${punch.employeeId}, ${punch.date}, ${punch.start}, ${punch.end}
      )
      on conflict (id) do update set
        start_minute = excluded.start_minute,
        end_minute = excluded.end_minute
    `);
  }

  for (const correction of state.corrections) {
    requireUuid(correction.id, "correction");
    requireUuid(correction.punchId, "punch");
    requireUuid(correction.employeeId, "employee");
    await tx.execute(sql`
      insert into workforce_roster_corrections (
        id, tenant_id, punch_id, employee_id, field, from_minute, to_minute, reason, status
      ) values (
        ${correction.id}, ${tenantId}, ${correction.punchId}, ${correction.employeeId}, ${correction.field},
        ${correction.from}, ${correction.to}, ${correction.reason}, ${correction.status}
      )
      on conflict (id) do update set status = excluded.status
    `);
  }
}

export async function readPersonalRoster(actor: ActorContext, locationId: string): Promise<RosterState> {
  requirePermission(actor, "workforce.availability.read", locationId);
  return withTenant(actor.tenantId, async (tx) => {
    await requireModule(tx, "workforce");
    const ruleRows = await rows<{ rules: RosterRules }>(
      tx,
      sql`select rules from workforce_roster_rules where location_id = ${locationId}`,
    );
    if (!ruleRows[0]) {
      await tx.execute(sql`
        insert into workforce_roster_rules (tenant_id, location_id, rules)
        values (${actor.tenantId}, ${locationId}, ${JSON.stringify(defaultRosterRules())}::jsonb)
        on conflict (tenant_id, location_id) do nothing
      `);
    }
    return readState(tx, locationId);
  });
}

export async function savePersonalRoster(input: {
  actor: ActorContext;
  locationId: string;
  state: RosterState;
  correlationId: string;
}): Promise<RosterState> {
  requirePermission(input.actor, "workforce.availability.write", input.locationId);
  return withTenant(input.actor.tenantId, async (tx) => {
    await requireModule(tx, "workforce");
    await writeState(tx, input.actor.tenantId, input.locationId, remapRosterIds(input.state));
    await insertAudit(tx, {
      tenantId: input.actor.tenantId,
      locationId: input.locationId,
      actorPrincipalId: input.actor.principalId,
      action: "workforce.roster.save",
      targetType: "workforce_roster",
      targetId: input.locationId,
      outcome: "success",
      correlationId: input.correlationId,
    });
    return readState(tx, input.locationId);
  });
}

export async function removePersonalEmployee(input: {
  actor: ActorContext;
  locationId: string;
  employeeId: string;
  correlationId: string;
}): Promise<RosterState> {
  requirePermission(input.actor, "workforce.availability.write", input.locationId);
  requireUuid(input.employeeId, "employee");
  return withTenant(input.actor.tenantId, async (tx) => {
    await requireModule(tx, "workforce");
    const found = await rows<{ id: string }>(
      tx,
      sql`
        select id from workforce_employees
        where id = ${input.employeeId} and location_id = ${input.locationId} and status = 'active'
      `,
    );
    if (!found[0]) throw new AppError("not_found", "employee");
    await tx.execute(sql`delete from workforce_roster_shifts where employee_id = ${input.employeeId}`);
    await tx.execute(sql`delete from workforce_employee_exceptions where employee_id = ${input.employeeId}`);
    await tx.execute(sql`delete from workforce_employee_availability where employee_id = ${input.employeeId}`);
    await tx.execute(sql`
      update workforce_employees set status = 'removed', updated_at = now() where id = ${input.employeeId}
    `);
    await insertAudit(tx, {
      tenantId: input.actor.tenantId,
      locationId: input.locationId,
      actorPrincipalId: input.actor.principalId,
      action: "workforce.roster.remove",
      targetType: "workforce_employee",
      targetId: input.employeeId,
      outcome: "success",
      correlationId: input.correlationId,
    });
    return readState(tx, input.locationId);
  });
}

export async function linkEmployeePrincipal(input: {
  tenantId: string;
  employeeId: string;
  principalId: string;
}): Promise<void> {
  requireUuid(input.employeeId, "employee");
  await withTenant(input.tenantId, async (tx) => {
    await tx.execute(sql`
      update workforce_employees
      set principal_id = ${input.principalId}, updated_at = now()
      where id = ${input.employeeId} and status = 'active'
    `);
  });
}

export async function readInviteEmployee(actor: ActorContext, locationId: string, employeeId: string): Promise<RosterEmployee> {
  requirePermission(actor, "workforce.availability.write", locationId);
  requireUuid(employeeId, "employee");
  return withTenant(actor.tenantId, async (tx) => {
    await requireModule(tx, "workforce");
    const found = await rows<{
      id: string;
      name: string;
      email: string | null;
      role: RosterEmployee["role"];
      target_hours: number;
      max_hours: number;
      priority: RosterEmployee["priority"];
      skills: unknown;
      principal_id: string | null;
    }>(
      tx,
      sql`
        select id, name, email, role, target_hours, max_hours, priority, skills, principal_id
        from workforce_employees
        where id = ${employeeId} and location_id = ${locationId} and status = 'active'
      `,
    );
    const row = found[0];
    if (!row) throw new AppError("not_found", "employee");
    return {
      id: row.id,
      name: row.name,
      email: row.email ?? "",
      role: row.role,
      targetHours: row.target_hours,
      maxHours: row.max_hours,
      priority: row.priority,
      skills: skillsOf(row.skills),
      principalId: row.principal_id,
      invited: false,
    };
  });
}
