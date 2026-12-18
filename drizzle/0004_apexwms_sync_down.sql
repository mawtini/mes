-- Migration 0004 (DOWN)

ALTER TABLE "finished_goods"
  DROP COLUMN IF EXISTS "wms_sync_error",
  DROP COLUMN IF EXISTS "wms_synced_at",
  DROP COLUMN IF EXISTS "wms_synced_hash";
