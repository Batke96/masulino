import { beforeEach, describe, expect, it, vi } from "vitest";

const sendReadyMail = vi.fn();

vi.mock("../outbox", () => ({
  sendReadyMail: (...args: unknown[]) => sendReadyMail(...args),
}));

vi.mock("../session", () => ({
  resolveDefaultScope: vi.fn(async () => ({
    actor: { principalId: "00000000-0000-4000-8000-000000000001", tenantId: "00000000-0000-4000-8000-000000000002" },
    locationId: "00000000-0000-4000-8000-000000000003",
  })),
}));

vi.mock("@masulino/reservations", () => ({
  acceptWebsiteRequest: vi.fn(async () => ({
    ok: true,
    reference: "MS-1",
    localDate: "2026-12-14",
    localTime: "10:00",
    durationMinutes: 210,
  })),
  deleteWebsiteRequest: vi.fn(),
  listWebsiteRequests: vi.fn(),
  rejectWebsiteRequest: vi.fn(),
  reviewWebsiteRequest: vi.fn(),
}));

vi.mock("@masulino/indoor-play", () => ({
  defaultPreparationTasks: () => [],
  planSeating: () => ({ ok: true }),
}));

import { handleWebsiteDecision } from "./buchungen";

describe("handleWebsiteDecision", () => {
  beforeEach(() => {
    sendReadyMail.mockReset();
  });

  it("keeps the booking when the mail drain throws", async () => {
    sendReadyMail.mockRejectedValue(new Error("smtp down"));
    const response = await handleWebsiteDecision(
      new Request("http://localhost/api/buchungen/annehmen", {
        method: "POST",
        body: JSON.stringify({ id: "00000000-0000-4000-8000-000000000004" }),
      }),
      "annehmen",
    );
    expect(response.status).toBe(200);
    expect(sendReadyMail).toHaveBeenCalledOnce();
    await expect(response.json()).resolves.toMatchObject({ ok: true, reference: "MS-1" });
  });
});
