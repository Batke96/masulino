import { beforeEach, describe, expect, it, vi } from "vitest";

const drainOutbox = vi.fn();

vi.mock("@masulino/core", () => ({
  drainOutbox: (...args: unknown[]) => drainOutbox(...args),
}));

vi.mock("@masulino/reservations", () => ({
  handleOutboxJob: vi.fn(),
  recordMailSend: vi.fn(),
}));

import { sendReadyMail } from "./outbox";

describe("sendReadyMail", () => {
  beforeEach(() => {
    drainOutbox.mockReset();
  });

  it("keeps going when the drain throws", async () => {
    drainOutbox.mockRejectedValue(new Error("smtp down"));
    await expect(sendReadyMail()).resolves.toBeUndefined();
  });

  it("asks again while a full batch was waiting", async () => {
    drainOutbox
      .mockResolvedValueOnce({ claimed: 10, succeeded: 10, failed: 0 })
      .mockResolvedValueOnce({ claimed: 1, succeeded: 1, failed: 0 });
    await sendReadyMail();
    expect(drainOutbox).toHaveBeenCalledTimes(2);
  });
});
