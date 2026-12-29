-- Migration 0008 (UP): actual production date of a batch, entered in Step 6 with the batch number.
-- `npm run db:push` makes the same change; this file is for reference / manual use.

ALTER TABLE "batches" ADD COLUMN IF NOT EXISTS "production_date" text DEFAULT '' NOT NULL;
