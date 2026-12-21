-- Toddlers sit with the party. Existing rows take the count from the notes line.

ALTER TABLE reservations
  ADD COLUMN toddler_count integer NOT NULL DEFAULT 0 CHECK (toddler_count >= 0 AND toddler_count <= 60);

UPDATE reservations
SET toddler_count = LEAST(
  60,
  GREATEST(
    0,
    COALESCE((regexp_match(notes, 'Kleinkinder: ([0-9]+)'))[1]::integer, 0)
  )
)
WHERE notes ~ 'Kleinkinder: [0-9]+';
