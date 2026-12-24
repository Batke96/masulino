import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { closePools, withTenant } from "@masulino/database";
import { defaultPreparationTasks, planSeating } from "@masulino/indoor-play";
import {
  createStaffBooking,
  enqueueConfirmationAndReminder,
  listWebsiteRequests,
  mailSendsByReservation,
  readMailSendPreview,
  recordMailSend,
} from "@masulino/reservations";
import { admin, lockFixture, reset, seed, staff, unlockFixture } from "./test/fixture";

const payload = {
  kind: "confirmation_deluxe",
  to: "gast@example.test",
  organizerName: "Anna Beispiel",
  reference: "MS-TEST1",
  localDate: "2026-12-05",
  localTime: "14:30",
  packageName: "Deluxe",
  cancellationPolicy: "Storno-Test.",
  reservationId: "",
  version: 1,
  templateSubject: "Hallo {Name}",
  templateText: "Buchung {Buchung} am {Termin}.",
};

describe.sequential("mail send proof", () => {
  beforeEach(async () => {
    await lockFixture();
    await reset();
  });

  afterEach(async () => {
    await unlockFixture();
  });

  afterAll(async () => {
    await closePools();
  });

  it("writes once, refuses overwrite, maps booking and request, and rebuilds the preview", async () => {
    const fixture = await seed();
    const booked = await createStaffBooking({
      actor: staff(fixture),
      input: {
        locationId: fixture.locationA,
        localDate: "2026-06-15",
        localTime: "14:00",
        childrenCount: 4,
        adultCount: 2,
        packageId: fixture.packageId,
        organizerName: "Familie Test",
        organizerEmail: "guest@example.test",
        organizerPhone: "030123",
        sourceChannel: "staff_phone",
        notes: "",
        mode: "confirm",
        idempotencyKey: "mail-send-booking",
      },
      correlationId: randomUUID(),
      planFloor: planSeating,
      preparationTasks: defaultPreparationTasks,
    });
    expect(booked.ok).toBe(true);
    if (!booked.ok) return;
    const reservationId = booked.booking.id;
    const reference = booked.booking.reference;

    const client = await admin();
    const jobs = await client.query<{ id: string; idempotency_key: string; payload: unknown }>(
      `select id, idempotency_key, payload from outbox_jobs where payload->>'reservationId' = $1 and job_type = 'reservation.confirmation'`,
      [reservationId],
    );
    const job = jobs.rows[0];
    expect(job).toBeTruthy();
    if (!job) {
      await client.end();
      return;
    }

    await recordMailSend({
      id: job.id,
      tenant_id: fixture.tenantA,
      job_type: "reservation.confirmation",
      payload: { ...payload, reservationId, reference },
      idempotency_key: job.idempotency_key,
    });
    const first = await client.query<{ id: string; sent_at: Date; subject: string }>(
      `select id, sent_at, subject from mail_sends where outbox_job_id = $1`,
      [job.id],
    );
    expect(first.rows).toHaveLength(1);
    await recordMailSend({
      id: job.id,
      tenant_id: fixture.tenantA,
      job_type: "reservation.confirmation",
      payload: { ...payload, reservationId, organizerName: "Andere Person" },
      idempotency_key: job.idempotency_key,
    });
    const second = await client.query<{ id: string; sent_at: Date; subject: string }>(
      `select id, sent_at, subject from mail_sends where outbox_job_id = $1`,
      [job.id],
    );
    expect(second.rows).toHaveLength(1);
    expect(second.rows[0]?.id).toBe(first.rows[0]?.id);
    expect(second.rows[0]?.subject).toBe(first.rows[0]?.subject);
    await expect(client.query(`update mail_sends set subject = 'neu' where id = $1`, [first.rows[0]?.id])).rejects.toThrow(
      /append-only/,
    );

    await client.query(`update outbox_jobs set status = 'succeeded' where id = $1`, [job.id]);
    await withTenant(fixture.tenantA, (tx) =>
      enqueueConfirmationAndReminder(tx, {
        tenantId: fixture.tenantA,
        locationId: fixture.locationA,
        reservationId,
        reference,
        version: 1,
      }),
    );
    const kept = await client.query<{ status: string }>(`select status from outbox_jobs where id = $1`, [job.id]);
    expect(kept.rows[0]?.status).toBe("succeeded");

    const requestId = randomUUID();
    await client.query(
      `insert into website_booking_requests (id, tenant_id, location_id, kind, status, payload, reservation_id)
       values ($1, $2, $3, 'geburtstag', 'abgelehnt', $4::jsonb, null)`,
      [
        requestId,
        fixture.tenantA,
        fixture.locationA,
        JSON.stringify({
          buchung: "geburtstag",
          datum: "2026-06-20",
          zeitfenster: "14:00–18:00",
          vorname: "Anna",
          nachname: "Beispiel",
          kinder: 6,
          kleinkinder: 0,
          erwachsene: 2,
        }),
      ],
    );
    const rejectJob = randomUUID();
    await client.query(
      `insert into outbox_jobs (id, tenant_id, job_type, payload, status, attempts, max_attempts, idempotency_key)
       values ($1, $2, 'website_request.rejection', $3::jsonb, 'succeeded', 1, 5, $4)`,
      [
        rejectJob,
        fixture.tenantA,
        JSON.stringify({
          ...payload,
          kind: "rejection",
          reservationId: "",
          reference: "",
          reason: "Kein Tisch frei.",
        }),
        `website_request.rejection:${requestId}`,
      ],
    );
    await recordMailSend({
      id: rejectJob,
      tenant_id: fixture.tenantA,
      job_type: "website_request.rejection",
      payload: {
        ...payload,
        kind: "rejection",
        reservationId: "",
        reference: "",
        reason: "Kein Tisch frei.",
      },
      idempotency_key: `website_request.rejection:${requestId}`,
    });
    await client.end();

    const bookingMails = await mailSendsByReservation({
      actor: staff(fixture),
      locationId: fixture.locationA,
      reservationIds: [reservationId],
    });
    expect(bookingMails.get(reservationId)?.map((item) => item.label)).toEqual(["Annahme Deluxe"]);

    const requests = await listWebsiteRequests({
      actor: staff(fixture),
      locationId: fixture.locationA,
      scope: "all",
    });
    const rejected = requests.find((row) => row.id === requestId);
    expect(rejected?.mails.map((item) => item.label)).toEqual(["Ablehnung"]);

    const preview = await readMailSendPreview({
      actor: staff(fixture),
      locationId: fixture.locationA,
      id: first.rows[0]!.id,
    });
    expect(preview.subject).toBe("Hallo Anna Beispiel");
    expect(preview.text).toContain(reference);
    expect(preview.html).toContain("Anna Beispiel");
  });
});
