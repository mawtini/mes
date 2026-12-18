-- Migration 0005 (UP): Receiving Inspection Record fields on raw material lots
-- (matches the RECEIVING INSPECTION RECORD sheet, ML-PD-FRM-15).
-- lot_number now holds the DO/Invoice Number and may repeat across lots.

ALTER TABLE "raw_materials"
  ADD COLUMN IF NOT EXISTS "received_date" text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "batch_number" text NULL,
  ADD COLUMN IF NOT EXISTS "manufacturer" text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "halal_cert" boolean NULL,
  ADD COLUMN IF NOT EXISTS "halal_cert_body" text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "truck_cleanliness" boolean NULL,
  ADD COLUMN IF NOT EXISTS "exterior_packaging" boolean NULL,
  ADD COLUMN IF NOT EXISTS "physical_appearance" boolean NULL,
  ADD COLUMN IF NOT EXISTS "coa" boolean NULL,
  ADD COLUMN IF NOT EXISTS "allergen_status" text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "checked_by" text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "approved_by" text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "lorry_plate_no" text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "remark" text NOT NULL DEFAULT '';

-- Existing lots: use the day they were created as the receiving Date.
UPDATE "raw_materials"
SET "received_date" = to_char("created_at", 'YYYY-MM-DD')
WHERE "received_date" = '';
