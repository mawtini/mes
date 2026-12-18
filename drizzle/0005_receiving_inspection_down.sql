-- Migration 0005 (DOWN): remove Receiving Inspection Record fields

ALTER TABLE "raw_materials"
  DROP COLUMN IF EXISTS "received_date",
  DROP COLUMN IF EXISTS "batch_number",
  DROP COLUMN IF EXISTS "manufacturer",
  DROP COLUMN IF EXISTS "halal_cert",
  DROP COLUMN IF EXISTS "halal_cert_body",
  DROP COLUMN IF EXISTS "truck_cleanliness",
  DROP COLUMN IF EXISTS "exterior_packaging",
  DROP COLUMN IF EXISTS "physical_appearance",
  DROP COLUMN IF EXISTS "coa",
  DROP COLUMN IF EXISTS "allergen_status",
  DROP COLUMN IF EXISTS "checked_by",
  DROP COLUMN IF EXISTS "approved_by",
  DROP COLUMN IF EXISTS "lorry_plate_no",
  DROP COLUMN IF EXISTS "remark";
