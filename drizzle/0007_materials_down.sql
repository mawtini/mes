-- Migration 0007 (DOWN): remove the materials list (deletes it!), DO quantities and invoice numbers.

ALTER TABLE "raw_materials" DROP COLUMN IF EXISTS "invoice_number";
ALTER TABLE "raw_materials" DROP COLUMN IF EXISTS "price_pending";
ALTER TABLE "raw_materials" DROP COLUMN IF EXISTS "pack_size";
ALTER TABLE "raw_materials" DROP COLUMN IF EXISTS "received_unit";
ALTER TABLE "raw_materials" DROP COLUMN IF EXISTS "received_qty";
DROP TABLE IF EXISTS "materials";
