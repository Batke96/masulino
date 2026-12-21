import { AppError } from "@masulino/contracts";
import { insertAudit, requirePermission, type ActorContext } from "@masulino/core";
import { rows, withTenant, type Tx } from "@masulino/database";
import { sql } from "drizzle-orm";

export type IntakeRules = {
  autoAccept: boolean;
  acceptBirthday: boolean;
  acceptKita: boolean;
  keepFull: boolean;
  acceptOpen: boolean;
};

export const defaultIntakeRules: IntakeRules = {
  autoAccept: false,
  acceptBirthday: true,
  acceptKita: true,
  keepFull: true,
  acceptOpen: false,
};

type IntakeRow = {
  auto_accept: boolean;
  accept_birthday: boolean;
  accept_kita: boolean;
  keep_full: boolean;
  accept_open: boolean;
};

function fromRow(row: IntakeRow | undefined): IntakeRules {
  if (!row) return { ...defaultIntakeRules };
  return {
    autoAccept: row.auto_accept === true,
    acceptBirthday: row.accept_birthday !== false,
    acceptKita: row.accept_kita !== false,
    keepFull: row.keep_full !== false,
    acceptOpen: row.accept_open === true,
  };
}

export async function readIntakeRules(tx: Tx, locationId: string): Promise<IntakeRules> {
  const found = await rows<IntakeRow>(
    tx,
    sql`
      select auto_accept, accept_birthday, accept_kita, keep_full, accept_open
      from reservation_intake_settings
      where location_id = ${locationId}
    `,
  );
  return fromRow(found[0]);
}

export async function readAutoAccept(tx: Tx, locationId: string): Promise<boolean> {
  return (await readIntakeRules(tx, locationId)).autoAccept;
}

export async function readIntakeSettings(args: {
  actor: ActorContext;
  locationId: string;
}): Promise<IntakeRules> {
  requirePermission(args.actor, "reservations.booking.read", args.locationId);
  return withTenant(args.actor.tenantId, async (tx) => readIntakeRules(tx, args.locationId));
}

export async function saveIntakeSettings(args: {
  actor: ActorContext;
  locationId: string;
  autoAccept: boolean;
  acceptBirthday?: boolean;
  acceptKita?: boolean;
  keepFull?: boolean;
  acceptOpen?: boolean;
  correlationId: string;
}): Promise<IntakeRules> {
  requirePermission(args.actor, "reservations.booking.create", args.locationId);
  if (typeof args.autoAccept !== "boolean") throw new AppError("validation", "auto_accept");
  return withTenant(args.actor.tenantId, async (tx) => {
    const current = await readIntakeRules(tx, args.locationId);
    const next: IntakeRules = {
      autoAccept: args.autoAccept,
      acceptBirthday: typeof args.acceptBirthday === "boolean" ? args.acceptBirthday : current.acceptBirthday,
      acceptKita: typeof args.acceptKita === "boolean" ? args.acceptKita : current.acceptKita,
      keepFull: typeof args.keepFull === "boolean" ? args.keepFull : current.keepFull,
      acceptOpen: typeof args.acceptOpen === "boolean" ? args.acceptOpen : current.acceptOpen,
    };
    await tx.execute(sql`
      insert into reservation_intake_settings (
        tenant_id, location_id, auto_accept, accept_birthday, accept_kita, keep_full, accept_open, updated_at
      )
      values (
        ${args.actor.tenantId}, ${args.locationId}, ${next.autoAccept}, ${next.acceptBirthday},
        ${next.acceptKita}, ${next.keepFull}, ${next.acceptOpen}, now()
      )
      on conflict (tenant_id, location_id)
      do update set
        auto_accept = excluded.auto_accept,
        accept_birthday = excluded.accept_birthday,
        accept_kita = excluded.accept_kita,
        keep_full = excluded.keep_full,
        accept_open = excluded.accept_open,
        updated_at = now()
    `);
    await insertAudit(tx, {
      tenantId: args.actor.tenantId,
      locationId: args.locationId,
      actorPrincipalId: args.actor.principalId,
      action: "reservations.intake.settings",
      targetType: "location",
      targetId: args.locationId,
      outcome: "success",
      correlationId: args.correlationId,
      changes: next,
    });
    return next;
  });
}
