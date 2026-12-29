-- Migration 0008 (DOWN): remove the production date of a batch

ALTER TABLE "batches" DROP COLUMN IF EXISTS "production_date";
