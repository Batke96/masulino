import { afterEach, describe, expect, it } from "vitest";
import { handleApiRequest } from "./api-entry";

const siteKey = "local-dev-site-key-16";

describe("api entry", () => {
  const previousKey = process.env.MASULINO_SITE_KEY;

  afterEach(() => {
    if (previousKey === undefined) delete process.env.MASULINO_SITE_KEY;
    else process.env.MASULINO_SITE_KEY = previousKey;
  });

  it("answers health without opening the database", async () => {
    const response = await handleApiRequest(new Request("http://staff.test/api/health"));
    expect(response.status).toBe(200);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true, service: "masulino-api" });
  });

  it("leaves unknown paths as not found", async () => {
    const response = await handleApiRequest(new Request("http://staff.test/api/missing"));
    expect(response.status).toBe(404);
  });

  it("refuses a public birthday call without the site key", async () => {
    delete process.env.MASULINO_SITE_KEY;
    const response = await handleApiRequest(
      new Request("http://staff.test/api/public/geburtstage", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ buchung: "geburtstag", website: "bot" }),
      }),
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "unavailable" });
  });

  it("accepts a website honeypot on the birthday route", async () => {
    process.env.MASULINO_SITE_KEY = siteKey;
    const response = await handleApiRequest(
      new Request("http://staff.test/api/public/geburtstage", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${siteKey}`,
        },
        body: JSON.stringify({ buchung: "geburtstag", website: "bot" }),
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('"ok":true');
  });

  it("refuses a birthday request whose window is not offered that day", async () => {
    process.env.MASULINO_SITE_KEY = siteKey;
    const response = await handleApiRequest(
      new Request("http://staff.test/api/public/geburtstage", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${siteKey}`,
        },
        body: JSON.stringify({
          buchung: "geburtstag",
          datum: "2026-11-24",
          zeitfenster: "10:00\u201314:00 Uhr",
          paket: "comfort",
          kind_name: "Lea",
          kind_alter: "7",
          kinder: 8,
          kleinkinder: 0,
          erwachsene: 2,
          erwachsenenZusatz: false,
          summeVorschau: 1000,
          vorname: "Anna",
          nachname: "Beispiel",
          anrede: "Frau",
          adresse: "Äppelallee 1",
          plz: "65203",
          email: "anna@example.com",
          telefon: "015100000000",
          nachricht: "",
          quelle: "",
          datenschutz: "on",
          website: "",
        }),
      }),
    );
    expect(response.status).toBe(400);
    const body = await response.text();
    expect(body).toContain('"ok":false');
    expect(body).not.toContain('"ok":true');
  });

  it("refuses a wrong bearer on the free-tables route", async () => {
    process.env.MASULINO_SITE_KEY = siteKey;
    const response = await handleApiRequest(
      new Request("http://staff.test/api/public/tische?datum=2026-12-12&zeitfenster=10%3A00%E2%80%9313%3A30%20Uhr", {
        headers: { authorization: "Bearer wrong-key-at-least-16" },
      }),
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "unauthorized" });
  });

  it("refuses a window the calendar does not offer that day", async () => {
    process.env.MASULINO_SITE_KEY = siteKey;
    const response = await handleApiRequest(
      new Request("http://staff.test/api/public/tische?datum=2026-12-11&zeitfenster=10%3A00%E2%80%9313%3A30%20Uhr", {
        headers: { authorization: `Bearer ${siteKey}` },
      }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false });
  });

  it("refuses a wrong bearer on the month route", async () => {
    process.env.MASULINO_SITE_KEY = siteKey;
    const response = await handleApiRequest(
      new Request("http://staff.test/api/public/tische/monat?monat=2026-12&art=geburtstag", {
        headers: { authorization: "Bearer wrong-key-at-least-16" },
      }),
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "unauthorized" });
  });

  it("refuses an unknown table kind on the month route", async () => {
    process.env.MASULINO_SITE_KEY = siteKey;
    const response = await handleApiRequest(
      new Request("http://staff.test/api/public/tische/monat?monat=2026-12&art=schule", {
        headers: { authorization: `Bearer ${siteKey}` },
      }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ ok: false });
  });

  it("refuses a wrong bearer on the opening-hours route", async () => {
    process.env.MASULINO_SITE_KEY = siteKey;
    const response = await handleApiRequest(
      new Request("http://staff.test/api/public/oeffnungszeiten?von=2026-11-14&bis=2026-11-14", {
        headers: { authorization: "Bearer wrong-key-at-least-16" },
      }),
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "unauthorized" });
  });
});
