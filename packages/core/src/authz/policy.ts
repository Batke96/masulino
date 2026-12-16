import type { Action, PermissionScope, RoleKey } from "@masulino/contracts";
import { moduleForAction, roleKeys } from "@masulino/contracts";

export type Grant = {
  roleKey: RoleKey;
  locationId: string | null;
};

export type MembershipStatus = "active" | "suspended" | "revoked";

export type AuthzInput = {
  membershipStatus: MembershipStatus;
  grants: readonly Grant[];
  entitlements: Readonly<Record<string, boolean>>;
  mfaSatisfied: boolean;
  /** Privileged TOTP applies only when this is true. Password sign-in leaves it unset. */
  mfaRequired?: boolean;
  locationId?: string | null;
};

export type AuthzReason = "membership" | "mfa" | "entitlement" | "permission" | "location";

export type AuthzDecision = { allow: true } | { allow: false; reason: AuthzReason };

const none = "none" as const;

type Matrix = Record<RoleKey, Record<Action, PermissionScope>>;

const noAccess = {
  "reservations.booking.read": none,
  "reservations.booking.create": none,
  "reservations.booking.update": none,
  "reservations.booking.cancel": none,
  "resources.manage": none,
  "content.notice.read": none,
  "content.notice.manage": none,
  "content.notice.publish": none,
  "core.users.invite": none,
  "core.roles.manage": none,
  "core.membership.read": none,
  "core.settings.read": none,
  "core.audit.read": none,
  "workforce.availability.read": none,
  "workforce.availability.write": none,
  "workforce.schedule.read": none,
  "workforce.schedule.propose": none,
  "workforce.schedule.publish": none,
  "workforce.time.read": none,
  "workforce.time.record": none,
  "workforce.time.correct": none,
  "workforce.time.approve": none,
  "workforce.compensation.read": none,
  "operations.checklist.read": none,
  "operations.checklist.complete": none,
  "operations.checklist.manage": none,
  "contacts.consent.read": none,
  "contacts.consent.write": none,
  "marketing.audience.read": none,
  "marketing.campaign.draft": none,
  "marketing.campaign.approve": none,
  "marketing.campaign.send": none,
  "loyalty.ledger.read": none,
  "loyalty.reward.issue": none,
  "loyalty.reward.redeem": none,
  "reporting.booked_value.read": none,
  "core.records.manage": none,
} satisfies Record<Action, PermissionScope>;

const fullAccess = {
  "reservations.booking.read": "tenant",
  "reservations.booking.create": "tenant",
  "reservations.booking.update": "tenant",
  "reservations.booking.cancel": "tenant",
  "resources.manage": "tenant",
  "content.notice.read": "tenant",
  "content.notice.manage": "tenant",
  "content.notice.publish": "tenant",
  "core.users.invite": "tenant",
  "core.roles.manage": "tenant",
  "core.membership.read": "tenant",
  "core.settings.read": "tenant",
  "core.audit.read": "tenant",
  "workforce.availability.read": "tenant",
  "workforce.availability.write": "tenant",
  "workforce.schedule.read": "tenant",
  "workforce.schedule.propose": "tenant",
  "workforce.schedule.publish": "tenant",
  "workforce.time.read": "tenant",
  "workforce.time.record": "tenant",
  "workforce.time.correct": "tenant",
  "workforce.time.approve": "tenant",
  "workforce.compensation.read": "tenant",
  "operations.checklist.read": "tenant",
  "operations.checklist.complete": "tenant",
  "operations.checklist.manage": "tenant",
  "contacts.consent.read": "tenant",
  "contacts.consent.write": "tenant",
  "marketing.audience.read": "tenant",
  "marketing.campaign.draft": "tenant",
  "marketing.campaign.approve": "tenant",
  "marketing.campaign.send": "tenant",
  "loyalty.ledger.read": "tenant",
  "loyalty.reward.issue": "tenant",
  "loyalty.reward.redeem": "tenant",
  "reporting.booked_value.read": "tenant",
  "core.records.manage": "tenant",
} satisfies Record<Action, PermissionScope>;

const bookingDesk = {
  ...noAccess,
  "reservations.booking.read": "location",
  "reservations.booking.create": "location",
  "reservations.booking.update": "location",
  "reservations.booking.cancel": "location",
} satisfies Record<Action, PermissionScope>;

const locationLead = {
  ...bookingDesk,
  "core.users.invite": "location",
} satisfies Record<Action, PermissionScope>;

export const permissionMatrix: Matrix = {
  tenant_owner: fullAccess,
  it: fullAccess,
  lead: locationLead,
  employee: bookingDesk,
};

export const privilegedRoles = ["tenant_owner", "it"] as const satisfies readonly RoleKey[];

export const staffRoleOrder = ["tenant_owner", "it", "lead", "employee"] as const satisfies readonly RoleKey[];

export const tenantWideRoles = ["tenant_owner", "it"] as const satisfies readonly RoleKey[];

export function roleNeedsLocation(role: RoleKey): boolean {
  return !(tenantWideRoles as readonly string[]).includes(role);
}

/** Keeps a stored role key when it is one of the four current roles. Unknown keys are dropped. */
export function canonicalRoleKey(roleKey: string): RoleKey | null {
  if ((roleKeys as readonly string[]).includes(roleKey)) return roleKey as RoleKey;
  return null;
}

export function grantsFromStored(
  rows: readonly { role_key: string; location_id: string | null }[],
): Grant[] {
  const grants: Grant[] = [];
  for (const row of rows) {
    const roleKey = canonicalRoleKey(row.role_key);
    if (!roleKey) continue;
    if (grants.some((grant) => grant.roleKey === roleKey && grant.locationId === row.location_id)) continue;
    grants.push({ roleKey, locationId: row.location_id });
  }
  return grants;
}

function resolvedGrant(grant: Grant): Grant | null {
  const roleKey = canonicalRoleKey(grant.roleKey);
  if (!roleKey) return null;
  return { roleKey, locationId: grant.locationId };
}

export const grantableRoles: Record<RoleKey, readonly RoleKey[]> = {
  tenant_owner: ["tenant_owner", "it", "lead", "employee"],
  it: ["it", "lead", "employee"],
  lead: ["lead", "employee"],
  employee: [],
};

export function holdsInvite(actor: AuthzInput): boolean {
  return actor.grants.some(
    (grant) => authorize({ ...actor, locationId: grant.locationId }, "core.users.invite").allow,
  );
}

export function rolesActorMayGrant(actor: AuthzInput): RoleKey[] {
  if (!holdsInvite(actor)) return [];
  const allowed = new Set<RoleKey>();
  for (const grant of actor.grants) {
    const role = canonicalRoleKey(grant.roleKey);
    if (!role) continue;
    if (!authorize({ ...actor, locationId: grant.locationId }, "core.users.invite").allow) continue;
    for (const next of grantableRoles[role]) allowed.add(next);
  }
  return staffRoleOrder.filter((role) => allowed.has(role));
}

export function canRemoveGrants(actor: AuthzInput, grants: readonly Grant[]): boolean {
  if (!holdsInvite(actor)) return false;
  if (grants.length === 0) return true;
  return grants.every((grant) => canAssignRole(actor, grant.roleKey, grant.locationId));
}

export function holdsPrivilegedGrant(grants: readonly Grant[]): boolean {
  return grants.some((grant) => {
    const role = canonicalRoleKey(grant.roleKey);
    return role !== null && (privilegedRoles as readonly string[]).includes(role);
  });
}

/**
 * Password is enough unless this deployment explicitly requires a second factor.
 * `devBypass` is only for the local `MASULINO_DEV_SESSION` path, which production refuses.
 */
export function mfaSatisfiedForSession(input: {
  grants: readonly Grant[];
  twoFactorEnabled: boolean;
  devBypass: boolean;
  mfaRequired?: boolean;
}): boolean {
  if (input.devBypass) return true;
  if (input.mfaRequired !== true) return true;
  if (!holdsPrivilegedGrant(input.grants)) return true;
  return input.twoFactorEnabled;
}

function holdsPrivilegedRole(grants: readonly Grant[]): boolean {
  return holdsPrivilegedGrant(grants);
}

export function authorize(input: AuthzInput, action: Action): AuthzDecision {
  if (input.membershipStatus !== "active") {
    return { allow: false, reason: "membership" };
  }

  const moduleId = moduleForAction(action);
  if (input.entitlements[moduleId] !== true) {
    return { allow: false, reason: "entitlement" };
  }

  if (input.mfaRequired === true && holdsPrivilegedRole(input.grants) && !input.mfaSatisfied) {
    return { allow: false, reason: "mfa" };
  }

  const matching = input.grants.flatMap((grant) => {
    const resolved = resolvedGrant(grant);
    return resolved ? [resolved] : [];
  }).filter((grant) => permissionMatrix[grant.roleKey][action] !== "none");
  if (matching.length === 0) {
    return { allow: false, reason: "permission" };
  }

  const tenantWide = matching.some(
    (grant) =>
      permissionMatrix[grant.roleKey][action] === "tenant" && grant.locationId === null,
  );
  if (tenantWide) return { allow: true };

  if (!input.locationId) {
    return { allow: false, reason: "location" };
  }

  const atLocation = matching.some(
    (grant) =>
      permissionMatrix[grant.roleKey][action] === "location" &&
      grant.locationId === input.locationId,
  );
  if (atLocation) return { allow: true };
  return { allow: false, reason: "location" };
}

export function allowedActions(input: AuthzInput): Action[] {
  const keys = Object.keys(permissionMatrix.tenant_owner) as Action[];
  return keys.filter((action) => authorize(input, action).allow);
}

export function canAssignRole(
  actor: AuthzInput,
  targetRole: RoleKey,
  targetLocationId: string | null,
): boolean {
  const invite = authorize({ ...actor, locationId: targetLocationId }, "core.users.invite");
  if (!invite.allow) return false;
  const resolved = actor.grants.flatMap((grant) => {
    const next = resolvedGrant(grant);
    return next ? [next] : [];
  });
  const allowed = resolved.some((grant) => grantableRoles[grant.roleKey].includes(targetRole));
  if (!allowed) return false;
  const tenantWide = resolved.some(
    (grant) => grant.locationId === null && grantableRoles[grant.roleKey].includes(targetRole),
  );
  if (tenantWide) return true;
  if (!targetLocationId) return false;
  return resolved.some(
    (grant) =>
      grant.locationId === targetLocationId && grantableRoles[grant.roleKey].includes(targetRole),
  );
}

const tenantWideAssignable = new Set<RoleKey>(["tenant_owner", "it"]);

/** Roles this actor may pass to inviteStaff. A location lead is checked at their own sites. */
export function rolesActorMayAssign(actor: AuthzInput): RoleKey[] {
  const sampleLocation = "00000000-0000-4000-8000-000000000001";
  const locations = actor.grants
    .map((grant) => grant.locationId)
    .filter((id): id is string => Boolean(id));
  return roleKeys.filter((role) => {
    if (tenantWideAssignable.has(role)) return canAssignRole(actor, role, null);
    const samples = locations.length > 0 ? locations : [sampleLocation];
    return samples.some((locationId) => canAssignRole(actor, role, locationId));
  });
}

const sensitiveKey = /email|phone|password|token|secret|cookie|authorization|notes/i;

export function redactChanges(input: Record<string, unknown>): Record<string, unknown> {
  const redacted: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    redacted[key] = sensitiveKey.test(key) ? "[redacted]" : value;
  }
  return redacted;
}
