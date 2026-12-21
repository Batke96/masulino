import { describe, expect, it } from "vitest";
import { withSignature } from "./mailbox-compose";

describe("mailbox signature", () => {
  it("appends the stored signature once", () => {
    expect(withSignature("Hallo", "Viele Grüße")).toBe("Hallo\n\nViele Grüße");
    expect(withSignature("Hallo\n\nViele Grüße", "Viele Grüße")).toBe("Hallo\n\nViele Grüße");
    expect(withSignature("Hallo", "  ")).toBe("Hallo");
  });
});
