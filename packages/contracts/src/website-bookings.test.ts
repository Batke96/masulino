import { describe, expect, it } from "vitest";
import { parseWebsiteApplication } from "./website-applications";
import { parseWebsiteBirthday, parseWebsiteBooking, parseWebsiteKita, windowEnd, windowMinutes } from "./website-bookings";
import { birthdayPreviewTotal, kitaPreviewTotal } from "./website-pricing";

const birthday = {
  buchung: "geburtstag",
  datum: "2026-11-07",
  zeitfenster: "10:00\u201313:30 Uhr",
  paket: "deluxe",
  kind_name: "Lea",
  kind_alter: "7",
  kinder: 8,
  kleinkinder: 0,
  erwachsene: 4,
  erwachsenenZusatz: true,
  summeVorschau: 21760,
  vorname: "Anna",
  nachname: "Beispiel",
  anrede: "Frau",
  adresse: "Äppelallee 1",
  plz: "65203",
  email: "anna@example.com",
  telefon: "015100000000",
  nachricht: "",
  quelle: "Google / Google Maps",
  datenschutz: "on",
  website: "",
};

const kita = {
  buchung: "kita",
  wunschtermin: "2026-11-12",
  zeitfenster: "09:00\u201313:00 Uhr",
  kinder: 20,
  paedagogen: 2,
  begleitpersonen: 0,
  summeVorschau: 19800,
  einrichtung: "Kita Sonnenschein",
  art: "Kita",
  ansprechpartner: "Mia Beispiel",
  anrede: "Herr",
  adresse: "Schulstraße 4",
  plz: "65203",
  email: "kita@example.com",
  telefon: "061100000",
  nachricht: "",
  quelle: "",
  datenschutz: "on",
  website: "",
};

const application = {
  kind: "bewerbung",
  name: "Lea Beispiel",
  telefon: "015100000000",
  email: "lea@example.com",
  alter: "17",
  stelle: "Service, Kasse & Spielbereich",
  beschaeftigung: "Minijob",
  tage: ["Freitag", "Samstag"],
  uhrzeiten: "nachmittags",
  stunden: "6–10 Stunden",
  start: "Ab sofort",
  startdatum: "",
  erfahrung: ["Kasse / Verkauf"],
  nachricht: "",
  datenschutz: "on",
  website: "",
};

describe("website booking intake", () => {
  it("accepts the birthday and kita examples", () => {
    expect(parseWebsiteBooking(birthday, "2026-11-07")).toMatchObject({ ok: true, kind: "booking" });
    expect(windowEnd("14:30\u201319:00 Uhr")).toBe("19:00");
    expect(windowMinutes("14:30\u201319:00 Uhr")).toBe(270);
    expect(parseWebsiteBooking(kita, "2026-11-07")).toMatchObject({ ok: true, kind: "booking" });
    expect(birthdayPreviewTotal({
      paket: "deluxe",
      kinder: 8,
      erwachsene: 4,
      erwachsenenZusatz: true,
      datum: "2026-11-07",
      kleinkinder: 0,
    })).toBe(21760);
    expect(kitaPreviewTotal(20, 0)).toBe(19800);
  });

  it("rejects a past date, a Saturday kita visit, a hyphen, and other booking kinds", () => {
    expect(parseWebsiteBooking(birthday, "2026-11-08").ok).toBe(false);
    expect(parseWebsiteBooking({ ...kita, wunschtermin: "2026-11-14" }, "2026-11-07").ok).toBe(false);
    expect(parseWebsiteBooking({ ...birthday, zeitfenster: "14:30-19:00 Uhr" }, "2026-11-07").ok).toBe(false);
    expect(parseWebsiteBooking({ ...birthday, buchung: "bewerbung" }, "2026-11-07").ok).toBe(false);
  });

  it("accepts only the window the date offers", () => {
    const weekdayCampaign = birthdayPreviewTotal({
      paket: "deluxe",
      kinder: 8,
      erwachsene: 4,
      erwachsenenZusatz: true,
      datum: "2026-11-10",
      kleinkinder: 0,
    });
    expect(
      parseWebsiteBooking(
        { ...birthday, datum: "2026-11-10", zeitfenster: "14:30\u201319:00 Uhr", summeVorschau: weekdayCampaign },
        "2026-11-07",
      ).ok,
    ).toBe(true);
    expect(parseWebsiteBooking({ ...birthday, zeitfenster: "14:30\u201319:00 Uhr" }, "2026-11-07").ok).toBe(false);
    expect(
      parseWebsiteBooking(
        {
          ...birthday,
          datum: "2026-12-24",
          zeitfenster: "12:00\u201317:00 Uhr",
          summeVorschau: birthdayPreviewTotal({
            paket: "deluxe",
            kinder: 8,
            erwachsene: 4,
            erwachsenenZusatz: true,
            datum: "2026-12-24",
            kleinkinder: 0,
          }),
        },
        "2026-11-07",
      ).ok,
    ).toBe(true);
    expect(parseWebsiteBooking({ ...birthday, datum: "2026-12-24", zeitfenster: "14:30\u201319:00 Uhr" }, "2026-11-07").ok).toBe(false);
    expect(parseWebsiteBooking({ ...birthday, quelle: "Flyer" }, "2026-11-07").ok).toBe(true);
    expect(parseWebsiteBooking({ ...birthday, quelle: "Flyer / Plakat" }, "2026-11-07").ok).toBe(false);
    expect(parseWebsiteBooking({ ...birthday, plz: "6520" }, "2026-11-07").ok).toBe(false);
  });

  it("rejects an adult extra outside deluxe and a non-empty honeypot without treating it as invalid", () => {
    expect(parseWebsiteBooking({ ...birthday, paket: "comfort", erwachsenenZusatz: true }, "2026-11-07").ok).toBe(false);
    expect(parseWebsiteBooking({ ...birthday, erwachsene: 0, erwachsenenZusatz: true }, "2026-11-07").ok).toBe(false);
    expect(parseWebsiteBooking({ ...birthday, website: "https://spam.example" }, "2026-11-07")).toEqual({
      ok: true,
      kind: "honeypot",
    });
    expect(parseWebsiteBooking({ buchung: "bewerbung", website: "bot" }, "2026-11-07")).toEqual({
      ok: true,
      kind: "honeypot",
    });
  });

  it("accepts optional fields, a numeric age, and an adjusted preview sum", () => {
    const { kleinkinder: _k, nachricht: _n, quelle: _q, ...withoutOptional } = birthday;
    expect(parseWebsiteBirthday(withoutOptional, "2026-11-07")).toMatchObject({ ok: true, kind: "booking" });
    expect(parseWebsiteBirthday({ ...birthday, kind_alter: 7 }, "2026-11-07")).toMatchObject({ ok: true, kind: "booking" });
    expect(parseWebsiteBirthday({ ...birthday, kinder: 2 }, "2026-11-07").ok).toBe(false);
    expect(parseWebsiteBirthday({ ...birthday, summeVorschau: 1000 }, "2026-11-07")).toMatchObject({
      ok: true,
      kind: "booking",
    });
    expect(parseWebsiteBirthday({ ...birthday, kinder: "8" }, "2026-11-07").ok).toBe(false);
    expect(parseWebsiteBirthday({ ...birthday, summeVorschau: 21760.5 }, "2026-11-07").ok).toBe(false);
    expect(parseWebsiteBirthday({ ...birthday, extra: true }, "2026-11-07").ok).toBe(false);
    const { website: _website, ...withoutWebsite } = birthday;
    expect(parseWebsiteBirthday(withoutWebsite, "2026-11-07").ok).toBe(false);
  });

  it("parses kita and applications on their own routes", () => {
    expect(parseWebsiteKita(kita, "2026-11-07")).toMatchObject({ ok: true, kind: "booking" });
    expect(parseWebsiteApplication(application)).toMatchObject({ ok: true, kind: "application" });
    expect(parseWebsiteApplication({ ...application, website: "bot" })).toEqual({ ok: true, kind: "honeypot" });
    expect(parseWebsiteApplication({ ...application, start: "Zu einem späteren Zeitpunkt", startdatum: "" }).ok).toBe(
      false,
    );
  });
});
