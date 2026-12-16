import { describe, expect, it } from "vitest";
import { openDuringPasswordChange } from "./src/password-gate";

describe("password change gate", () => {
  it("leaves session, sign-out and the password routes open", () => {
    expect(openDuringPasswordChange("/api/session")).toBe(true);
    expect(openDuringPasswordChange("/api/auth/sign-out")).toBe(true);
    expect(openDuringPasswordChange("/api/account/password")).toBe(true);
    expect(openDuringPasswordChange("/api/account/password/forgot")).toBe(true);
    expect(openDuringPasswordChange("/api/account/password/reset")).toBe(true);
    expect(openDuringPasswordChange("/api/health")).toBe(true);
    expect(openDuringPasswordChange("/api/public/oeffnungszeiten")).toBe(true);
  });

  it("closes the workplace until the temporary password is replaced", () => {
    expect(openDuringPasswordChange("/api/workspace")).toBe(false);
    expect(openDuringPasswordChange("/api/reservations/span")).toBe(false);
    expect(openDuringPasswordChange("/api/staff/users")).toBe(false);
    expect(openDuringPasswordChange("/api/staff/users/reset")).toBe(false);
  });
});
