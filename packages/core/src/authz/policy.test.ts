import { describe, expect, it } from "vitest";
import { actions, type Action, type RoleKey } from "@masulino/contracts";
import {
  authorize,
  canAssignRole,
  canRemoveGrants,
  canonicalRoleKey,
  grantableRoles,
  grantsFromStored,
  mfaSatisfiedForSession,
  permissionMatrix,
  redactChanges,
  roleNeedsLocation,
  rolesActorMayAssign,
  rolesActorMayGrant,
} from "./policy";
import type { AuthzInput, Grant } from "./policy";

function actor(role: RoleKey, locationId: string | null, extra: Partial<AuthzInput> = {}): AuthzInput {
  return {
    membershipStatus: "active",
    grants: [{ roleKey: role, locationId }],
    entitlements: {
      core: true,
      reservations: true,
      workforce: true,
      operations: true,
      contacts: true,
      marketing: true,
      loyalty: true,
      content: true,
    },
    mfaSatisfied: true,
    ...extra,
  };
}

function legacyActor(roleKey: string, locationId: string | null, extra: Partial<AuthzInput> = {}): AuthzInput {
  return actor("employee", locationId, {
    ...extra,
    grants: [{ roleKey: roleKey as RoleKey, locationId }],
  });
}

describe("permission matrix", () => {
  it("covers every action for the four roles", () => {
    const roles = Object.keys(permissionMatrix) as RoleKey[];
    expect(roles).toEqual(["tenant_owner", "it", "lead", "employee"]);
    for (const role of roles) {
      expect(Object.keys(permissionMatrix[role]).sort()).toEqual([...actions].sort());
    }
  });

  it("lets a lead and a Mitarbeiter book only at the granted location", () => {
    for (const role of ["lead", "employee"] as const) {
      expect(authorize(actor(role, "loc-a", { locationId: "loc-a" }), "reservations.booking.create")).toEqual({
        allow: true,
      });
      expect(authorize(actor(role, "loc-a", { locationId: "loc-a" }), "reservations.booking.cancel")).toEqual({
        allow: true,
      });
      expect(authorize(actor(role, "loc-a", { locationId: "loc-b" }), "reservations.booking.create").allow).toBe(false);
      expect(authorize(actor(role, "loc-a"), "resources.manage").allow).toBe(false);
    }
  });

  it("denies a booking desk without a location, a revoked member, and a disabled module", () => {
    expect(authorize(actor("employee", null, { locationId: "loc-a" }), "reservations.booking.read")).toEqual({
      allow: false,
      reason: "location",
    });
    expect(
      authorize(actor("lead", "loc-a", { membershipStatus: "revoked", locationId: "loc-a" }), "reservations.booking.read"),
    ).toEqual({ allow: false, reason: "membership" });
    expect(
      authorize(
        actor("tenant_owner", null, { entitlements: { core: true, reservations: false } }),
        "reservations.booking.create",
      ),
    ).toEqual({ allow: false, reason: "entitlement" });
  });

  it("lets privileged roles through on a password when the second factor is off", () => {
    for (const roleKey of ["tenant_owner", "it"] as const) {
      expect(
        mfaSatisfiedForSession({
          grants: [{ roleKey, locationId: null }],
          twoFactorEnabled: false,
          devBypass: false,
        }),
      ).toBe(true);
    }
    expect(authorize(actor("it", null, { mfaSatisfied: false }), "core.records.manage")).toEqual({ allow: true });
    expect(authorize(actor("tenant_owner", null, { mfaSatisfied: false }), "core.roles.manage").allow).toBe(true);
    expect(authorize(actor("lead", "loc-a", { mfaSatisfied: false, locationId: "loc-a" }), "reservations.booking.read")).toEqual({
      allow: true,
    });
  });

  it("requires the second factor only for Inhaber and IT", () => {
    expect(
      mfaSatisfiedForSession({
        grants: [{ roleKey: "tenant_owner", locationId: null }],
        twoFactorEnabled: false,
        devBypass: false,
        mfaRequired: true,
      }),
    ).toBe(false);
    expect(
      mfaSatisfiedForSession({
        grants: [{ roleKey: "it", locationId: null }],
        twoFactorEnabled: true,
        devBypass: false,
        mfaRequired: true,
      }),
    ).toBe(true);
    expect(
      mfaSatisfiedForSession({
        grants: [{ roleKey: "lead", locationId: "loc-a" }],
        twoFactorEnabled: false,
        devBypass: false,
        mfaRequired: true,
      }),
    ).toBe(true);
    expect(
      mfaSatisfiedForSession({
        grants: [{ roleKey: "employee", locationId: "loc-a" }],
        twoFactorEnabled: false,
        devBypass: false,
        mfaRequired: true,
      }),
    ).toBe(true);
    expect(authorize(actor("it", null, { mfaSatisfied: false, mfaRequired: true }), "core.records.manage")).toEqual({
      allow: false,
      reason: "mfa",
    });
    expect(
      authorize(actor("lead", "loc-a", { mfaSatisfied: false, mfaRequired: true, locationId: "loc-a" }), "reservations.booking.read"),
    ).toEqual({ allow: true });
  });

  it("gives IT the same workplace as the owner, without the power to grant an owner", () => {
    const itActor = actor("it", null);
    expect(authorize(itActor, "core.roles.manage")).toEqual({ allow: true });
    expect(authorize(itActor, "reservations.booking.create")).toEqual({ allow: true });
    expect(authorize(itActor, "workforce.compensation.read")).toEqual({ allow: true });
    expect(authorize(itActor, "core.records.manage")).toEqual({ allow: true });
    expect(authorize(actor("tenant_owner", null), "core.roles.manage")).toEqual({ allow: true });
    expect(canAssignRole(itActor, "it", null)).toBe(true);
    expect(canAssignRole(itActor, "lead", "loc-a")).toBe(true);
    expect(canAssignRole(itActor, "employee", "loc-a")).toBe(true);
    expect(canAssignRole(itActor, "tenant_owner", null)).toBe(false);
    expect(rolesActorMayAssign(itActor)).toEqual(["it", "lead", "employee"]);
    expect(rolesActorMayGrant(itActor)).toEqual(["it", "lead", "employee"]);
    expect(canRemoveGrants(itActor, [{ roleKey: "employee", locationId: "loc-a" }])).toBe(true);
    expect(canRemoveGrants(itActor, [{ roleKey: "it", locationId: null }])).toBe(true);
    expect(canRemoveGrants(itActor, [{ roleKey: "tenant_owner", locationId: null }])).toBe(false);
  });

  it("lets the owner grant every role and keeps the booking desk from granting any", () => {
    expect(grantableRoles.tenant_owner).toEqual(["tenant_owner", "it", "lead", "employee"]);
    expect(grantableRoles.it).toEqual(["it", "lead", "employee"]);
    expect(grantableRoles.lead).toEqual([]);
    expect(grantableRoles.employee).toEqual([]);
    expect(rolesActorMayGrant(actor("tenant_owner", null))).toEqual(["tenant_owner", "it", "lead", "employee"]);
    expect(rolesActorMayAssign(actor("tenant_owner", null))).toEqual(["tenant_owner", "it", "lead", "employee"]);
    expect(canAssignRole(actor("tenant_owner", null), "tenant_owner", null)).toBe(true);
    expect(canAssignRole(actor("tenant_owner", null), "lead", "loc-a")).toBe(true);
    expect(canAssignRole(actor("lead", "loc-a"), "employee", "loc-a")).toBe(false);
    expect(canAssignRole(actor("employee", "loc-a"), "employee", "loc-a")).toBe(false);
    expect(canRemoveGrants(actor("lead", "loc-a"), [{ roleKey: "employee", locationId: "loc-a" }])).toBe(false);
    expect(canRemoveGrants(actor("tenant_owner", null), [{ roleKey: "tenant_owner", locationId: null }])).toBe(true);
    expect(canRemoveGrants(actor("tenant_owner", null), [{ roleKey: "it", locationId: null }])).toBe(true);
    expect(roleNeedsLocation("lead")).toBe(true);
    expect(roleNeedsLocation("employee")).toBe(true);
    expect(roleNeedsLocation("it")).toBe(false);
    expect(roleNeedsLocation("tenant_owner")).toBe(false);
  });

  it("keeps the booking desk off the rest of the workplace", () => {
    const location = { locationId: "loc-a" };
    for (const role of ["lead", "employee"] as const) {
      expect(authorize(actor(role, "loc-a", location), "core.users.invite")).toEqual({ allow: false, reason: "permission" });
      expect(authorize(actor(role, "loc-a", location), "reporting.booked_value.read")).toEqual({
        allow: false,
        reason: "permission",
      });
      expect(authorize(actor(role, "loc-a", location), "workforce.schedule.read")).toEqual({
        allow: false,
        reason: "permission",
      });
      expect(authorize(actor(role, "loc-a", location), "content.notice.read")).toEqual({
        allow: false,
        reason: "permission",
      });
      expect(authorize(actor(role, "loc-a", location), "core.records.manage")).toEqual({
        allow: false,
        reason: "permission",
      });
    }
    expect(authorize(actor("tenant_owner", null), "workforce.compensation.read")).toEqual({ allow: true });
    expect(authorize(actor("it", null), "marketing.campaign.approve")).toEqual({ allow: true });
  });

  it("reads a stored legacy role as its new role", () => {
    expect(canonicalRoleKey("tenant_administrator")).toBe("it");
    expect(canonicalRoleKey("location_manager")).toBe("lead");
    expect(canonicalRoleKey("shift_lead")).toBe("lead");
    expect(canonicalRoleKey("reception")).toBe("employee");
    expect(canonicalRoleKey("lead")).toBe("lead");
    expect(canonicalRoleKey("unknown")).toBeNull();
    expect(
      grantsFromStored([
        { role_key: "location_manager", location_id: "loc-a" },
        { role_key: "shift_lead", location_id: "loc-a" },
        { role_key: "reception", location_id: "loc-a" },
      ]),
    ).toEqual([
      { roleKey: "lead", locationId: "loc-a" },
      { roleKey: "employee", locationId: "loc-a" },
    ] satisfies Grant[]);
    expect(
      authorize(legacyActor("reception", "loc-a", { locationId: "loc-a" }), "reservations.booking.create"),
    ).toEqual({ allow: true });
    expect(authorize(legacyActor("tenant_administrator", null), "core.roles.manage")).toEqual({ allow: true });
    expect(authorize(legacyActor("location_manager", "loc-a", { locationId: "loc-a" }), "resources.manage")).toEqual({
      allow: false,
      reason: "permission",
    });
    expect(
      mfaSatisfiedForSession({
        grants: [{ roleKey: "location_manager" as RoleKey, locationId: "loc-a" }],
        twoFactorEnabled: false,
        devBypass: false,
        mfaRequired: true,
      }),
    ).toBe(true);
  });

  it("redacts contact fields in audit changes", () => {
    expect(
      redactChanges({
        status: "confirmed",
        organizerEmail: "a@example.test",
        organizerPhone: "123",
        notes: "secret",
        password: "not-stored",
      }),
    ).toEqual({
      status: "confirmed",
      organizerEmail: "[redacted]",
      organizerPhone: "[redacted]",
      notes: "[redacted]",
      password: "[redacted]",
    });
  });
});

describe("documented denies", () => {
  const denied: Array<[RoleKey, Action]> = [
    ["lead", "resources.manage"],
    ["lead", "core.users.invite"],
    ["lead", "reporting.booked_value.read"],
    ["lead", "workforce.schedule.read"],
    ["lead", "content.notice.read"],
    ["employee", "resources.manage"],
    ["employee", "core.users.invite"],
    ["employee", "reporting.booked_value.read"],
    ["employee", "workforce.time.record"],
    ["employee", "core.records.manage"],
  ];

  it.each(denied)("denies %s for %s", (role, action) => {
    const decision = authorize(actor(role, "loc-a", { locationId: "loc-a" }), action);
    expect(decision.allow).toBe(false);
  });
});
