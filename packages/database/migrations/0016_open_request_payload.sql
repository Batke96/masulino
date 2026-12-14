-- One open website form per payload. Accepted and rejected rows stay out of the index.

WITH ranked AS (
  SELECT id, row_number() OVER (
    PARTITION BY tenant_id, location_id, payload_hash
    ORDER BY received_at, id
  ) AS n
  FROM website_booking_requests
  WHERE payload_hash IS NOT NULL
    AND status IN ('angefragt', 'bearbeitet')
)
UPDATE website_booking_requests AS request
SET status = 'abgelehnt',
    rejection_reason = 'Doppelt eingegangen',
    decided_at = now()
FROM ranked
WHERE request.id = ranked.id
  AND ranked.n > 1;

CREATE UNIQUE INDEX website_booking_requests_open_payload_uidx
  ON website_booking_requests (tenant_id, location_id, payload_hash)
  WHERE payload_hash IS NOT NULL
    AND status IN ('angefragt', 'bearbeitet');

-- Applications have only the status eingegangen, so a later copy is deleted.
WITH ranked AS (
  SELECT id, row_number() OVER (
    PARTITION BY tenant_id, location_id, payload_hash
    ORDER BY received_at, id
  ) AS n
  FROM website_applications
  WHERE payload_hash IS NOT NULL
    AND status = 'eingegangen'
)
DELETE FROM website_applications AS application
USING ranked
WHERE application.id = ranked.id
  AND ranked.n > 1;

CREATE UNIQUE INDEX website_applications_open_payload_uidx
  ON website_applications (tenant_id, location_id, payload_hash)
  WHERE payload_hash IS NOT NULL
    AND status = 'eingegangen';
