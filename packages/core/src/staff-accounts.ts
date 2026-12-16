import { randomUUID } from "node:crypto";
import {
  AppError,
  type CreateStaffAccountInput,
  type RoleKey,
} from "@masulino/contracts";
import { rows, withTenant } from "@masulino/database";
import { sql } from "drizzle-orm";
import {
  authorize,
  canAssignRole,
  canRemoveGrants,
  canonicalRoleKey,
  holdsInvite,
  roleNeedsLocation,
  rolesActorMayGrant,
  staffRoleOrder,
  type Grant,
} from "./authz/policy";
import {
  countActiveOwners,
  ensurePrincipal,
  insertAudit,
  type ActorContext,
} from "./platform";
import { markPasswordMustChange, setPasswordMustChange, temporaryPassword } from "./passwords";

export type StaffCredentialPort = {
  provision(input: { email: string; name: string; password: string }): Promise<{ subject: string }>;
  retire(subject: string): Promise<void>;
  replacePassword(subject: string, password: string): Promise<void>;
  revokeSessions(subject: string, keepToken?: string | null): Promise<void>;
  verifyPassword(subject: string, password: string): Promise<boolean>;
};

export type StaffPerson = {
  membershipId: string;
  name: string;
  email: string;
  roleKey: RoleKey;
  locationId: string | null;
  locationName: string | null;
  removable: boolean;
};

export type StaffDirectory = {
  people: StaffPerson[];
  roles: Array<{ roleKey: RoleKey; needsLocation: boolean }>;
  locations: Array<{ id: string; name: string }>;
};

function assertAccountShape(input: CreateStaffAccountInput): { email: string; name: string } {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  if (name.length < 1 || name.length > 120) throw new AppError("validation", "name");
  if (!email.includes("@") || email.length > 200) throw new AppError("validation", "email");
  if (roleNeedsLocation(input.roleKey) && !input.locationId) {
    throw new AppError("validation", "location_required");
  }
  if (!roleNeedsLocation(input.roleKey) && input.locationId) {
    throw new AppError("validation", "location_not_allowed");
  }
  return { email, name };
}

function seesEveryAccount(actor: ActorContext): boolean {
  return actor.grants.some(
    (grant) =>
      grant.locationId === null &&
      authorize({ ...actor, locationId: null }, "core.users.invite").allow,
  );
}

function managedLocationIds(actor: ActorContext): Set<string> | null {
  if (seesEveryAccount(actor)) return null;
  const sites = new Set<string>();
  for (const grant of actor.grants) {
    if (!grant.locationId) continue;
    if (
      canAssignRole(actor, "employee", grant.locationId) ||
      canAssignRole(actor, "lead", grant.locationId)
    ) {
      sites.add(grant.locationId);
    }
  }
  return sites;
}

function accountInScope(actor: ActorContext, grants: readonly Grant[]): boolean {
  const sites = managedLocationIds(actor);
  if (sites === null) return true;
  if (grants.length === 0) return false;
  return grants.every(
    (grant) =>
      (grant.roleKey === "lead" || grant.roleKey === "employee") &&
      grant.locationId !== null &&
      sites.has(grant.locationId),
  );
}

export async function listStaffDirectory(actor: ActorContext): Promise<StaffDirectory> {
  if (!holdsInvite(actor)) throw new AppError("forbidden", "permission");
  return withTenant(actor.tenantId, async (tx) => {
    const membershipRows = await rows<{
      membership_id: string;
      display_name: string | null;
      email: string | null;
      role_key: string | null;
      location_id: string | null;
      location_name: string | null;
    }>(
      tx,
      sql`
        select m.id as membership_id, p.display_name, p.email, g.role_key, g.location_id, l.name as location_name
        from memberships m
        join principals p on p.id = m.principal_id
        left join grants g on g.membership_id = m.id
        left join locations l on l.id = g.location_id
        where m.status = 'active'
        order by p.display_name, g.role_key
      `,
    );
    const owners = await countActiveOwners(tx);
    const grouped = new Map<
      string,
      { name: string; email: string; grants: Grant[]; locationNames: Map<string, string | null> }
    >();
    for (const row of membershipRows) {
      const current = grouped.get(row.membership_id) ?? {
        name: row.display_name?.trim() || "Ohne Namen",
        email: row.email ?? "",
        grants: [],
        locationNames: new Map<string, string | null>(),
      };
      const roleKey = row.role_key ? canonicalRoleKey(row.role_key) : null;
      if (roleKey && !current.grants.some((grant) => grant.roleKey === roleKey && grant.locationId === row.location_id)) {
        current.grants.push({ roleKey, locationId: row.location_id });
        current.locationNames.set(`${roleKey}:${row.location_id ?? ""}`, row.location_name);
      }
      grouped.set(row.membership_id, current);
    }
    const people: StaffPerson[] = [];
    for (const [membershipId, person] of grouped) {
      const primary = staffRoleOrder.find((role) => person.grants.some((grant) => grant.roleKey === role));
      const grant = person.grants.find((item) => item.roleKey === primary) ?? person.grants[0];
      if (!grant || !accountInScope(actor, person.grants)) continue;
      const isOwner = person.grants.some((item) => item.roleKey === "tenant_owner");
      people.push({
        membershipId,
        name: person.name,
        email: person.email,
        roleKey: grant.roleKey,
        locationId: grant.locationId,
        locationName: person.locationNames.get(`${grant.roleKey}:${grant.locationId ?? ""}`) ?? null,
        removable: canRemoveGrants(actor, person.grants) && !(isOwner && owners <= 1),
      });
    }
    people.sort((left, right) => left.name.localeCompare(right.name, "de"));
    const locationRows = await rows<{ id: string; name: string }>(
      tx,
      sql`
        select id, name from locations
        where status = 'active'
        order by case when slug = 'wiesbaden' then 0 else 1 end, name
      `,
    );
    const sites = managedLocationIds(actor);
    return {
      people,
      roles: rolesActorMayGrant(actor).map((roleKey) => ({
        roleKey,
        needsLocation: roleNeedsLocation(roleKey),
      })),
      locations: sites === null ? locationRows : locationRows.filter((location) => sites.has(location.id)),
    };
  });
}

export async function createStaffAccount(
  actor: ActorContext,
  input: CreateStaffAccountInput,
  correlationId: string,
  credentials: StaffCredentialPort,
): Promise<{ principalId: string; membershipId: string; email: string; roleKey: RoleKey; password: string }> {
  if (!canAssignRole(actor, input.roleKey, input.locationId)) {
    throw new AppError("forbidden", "grant_outside_authority");
  }
  const { email, name } = assertAccountShape(input);
  await withTenant(actor.tenantId, async (tx) => {
    if (input.locationId) {
      const location = await rows<{ id: string }>(
        tx,
        sql`select id from locations where id = ${input.locationId} and status = 'active'`,
      );
      if (!location[0]) throw new AppError("not_found", "location");
    }
    const existing = await rows<{ status: string }>(
      tx,
      sql`
        select m.status
        from memberships m
        join principals p on p.id = m.principal_id
        where lower(p.email) = ${email}
      `,
    );
    if (existing.some((row) => row.status === "active")) {
      throw new AppError("conflict", "already_member");
    }
  });

  const password = temporaryPassword();
  let subject: string | null = null;
  try {
    subject = (await credentials.provision({ email, name, password })).subject;
    const principalId = await ensurePrincipal({ id: subject, email, name });
    const membershipId = randomUUID();
    await withTenant(actor.tenantId, async (tx) => {
      await tx.execute(sql`
        insert into memberships (id, tenant_id, principal_id, status)
        values (${membershipId}, ${actor.tenantId}, ${principalId}, 'active')
      `);
      await tx.execute(sql`
        insert into grants (tenant_id, membership_id, role_key, location_id)
        values (${actor.tenantId}, ${membershipId}, ${input.roleKey}, ${input.locationId})
      `);
      await markPasswordMustChange(tx, principalId, true);
      await insertAudit(tx, {
        tenantId: actor.tenantId,
        locationId: input.locationId,
        actorPrincipalId: actor.principalId,
        action: "core.users.create",
        targetType: "principal",
        targetId: principalId,
        outcome: "success",
        correlationId,
        changes: { email, roleKey: input.roleKey, locationId: input.locationId },
      });
    });
    return { principalId, membershipId, email, roleKey: input.roleKey, password };
  } catch (error) {
    if (subject) {
      try {
        await credentials.retire(subject);
      } catch {
        console.error("staff login was not retired");
      }
    }
    throw error;
  }
}

export async function removeStaffAccount(
  actor: ActorContext,
  membershipId: string,
  correlationId: string,
  credentials: StaffCredentialPort,
): Promise<void> {
  const subject = await withTenant(actor.tenantId, async (tx) => {
    const target = await rows<{ id: string; status: string; subject: string; email: string | null }>(
      tx,
      sql`
        select m.id, m.status, p.subject, p.email
        from memberships m
        join principals p on p.id = m.principal_id
        where m.id = ${membershipId}
      `,
    );
    const membership = target[0];
    if (!membership || membership.status !== "active") throw new AppError("not_found", "membership");
    const grantRows = await rows<{ role_key: string; location_id: string | null }>(
      tx,
      sql`select role_key, location_id from grants where membership_id = ${membership.id}`,
    );
    const grants: Grant[] = [];
    for (const row of grantRows) {
      const roleKey = canonicalRoleKey(row.role_key);
      if (!roleKey) continue;
      if (grants.some((grant) => grant.roleKey === roleKey && grant.locationId === row.location_id)) continue;
      grants.push({ roleKey, locationId: row.location_id });
    }
    if (!canRemoveGrants(actor, grants)) {
      throw new AppError("forbidden", "grant_outside_authority");
    }
    const isOwner = grants.some((grant) => grant.roleKey === "tenant_owner");
    if (isOwner && (await countActiveOwners(tx)) <= 1) {
      throw new AppError("last_owner", "last_owner");
    }
    await tx.execute(sql`
      update memberships set status = 'revoked', updated_at = now() where id = ${membership.id}
    `);
    await insertAudit(tx, {
      tenantId: actor.tenantId,
      actorPrincipalId: actor.principalId,
      action: "core.users.remove",
      targetType: "membership",
      targetId: membership.id,
      outcome: "success",
      correlationId,
      changes: {
        email: membership.email ?? "",
        roleKey: grants[0]?.roleKey ?? null,
        status: "revoked",
      },
    });
    return membership.subject;
  });
  try {
    await credentials.retire(subject);
  } catch {
    console.error("staff login was not retired");
    throw new AppError("conflict", "login_not_retired");
  }
}

export async function resetStaffPassword(
  actor: ActorContext,
  membershipId: string,
  correlationId: string,
  credentials: StaffCredentialPort,
): Promise<{ email: string; password: string }> {
  const target = await withTenant(actor.tenantId, async (tx) => {
    const found = await rows<{
      id: string;
      status: string;
      subject: string;
      email: string | null;
      principal_id: string;
    }>(
      tx,
      sql`
        select m.id, m.status, p.subject, p.email, p.id as principal_id
        from memberships m
        join principals p on p.id = m.principal_id
        where m.id = ${membershipId}
      `,
    );
    const membership = found[0];
    if (!membership || membership.status !== "active") throw new AppError("not_found", "membership");
    const grantRows = await rows<{ role_key: string; location_id: string | null }>(
      tx,
      sql`select role_key, location_id from grants where membership_id = ${membership.id}`,
    );
    const grants: Grant[] = [];
    for (const row of grantRows) {
      const roleKey = canonicalRoleKey(row.role_key);
      if (!roleKey) continue;
      if (grants.some((grant) => grant.roleKey === roleKey && grant.locationId === row.location_id)) continue;
      grants.push({ roleKey, locationId: row.location_id });
    }
    if (!canRemoveGrants(actor, grants)) {
      throw new AppError("forbidden", "grant_outside_authority");
    }
    return {
      principalId: membership.principal_id,
      subject: membership.subject,
      email: membership.email ?? "",
    };
  });
  const password = temporaryPassword();
  await credentials.replacePassword(target.subject, password);
  await credentials.revokeSessions(target.subject);
  await setPasswordMustChange(target.principalId, true);
  await withTenant(actor.tenantId, async (tx) => {
    await insertAudit(tx, {
      tenantId: actor.tenantId,
      actorPrincipalId: actor.principalId,
      action: "core.users.password_reset",
      targetType: "principal",
      targetId: target.principalId,
      outcome: "success",
      correlationId,
      changes: { email: target.email },
    });
  });
  return { email: target.email, password };
}
