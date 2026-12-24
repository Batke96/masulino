import { describe, expect, it } from "vitest";
import { sanitizeSvg } from "./mailbox-assets";

describe("mailbox assets", () => {
  it("keeps a plain svg and rejects script", () => {
    expect(sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).toContain("<svg");
    expect(() => sanitizeSvg('<svg><script>alert(1)</script></svg>')).toThrow();
  });
});
