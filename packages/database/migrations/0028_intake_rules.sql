-- Editable rules for automatic website intake. Defaults keep the current switch behaviour.

ALTER TABLE reservation_intake_settings
  ADD COLUMN IF NOT EXISTS accept_birthday boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS accept_kita boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS keep_full boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS accept_open boolean NOT NULL DEFAULT false;
