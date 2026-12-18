-- Migration 0004 (UP): track which finished-goods lots have been sent to ApexWMS

ALTER TABLE "finished_goods"
  ADD COLUMN IF NOT EXISTS "wms_synced_hash" text NULL,
  ADD COLUMN IF NOT EXISTS "wms_synced_at" timestamp NULL,
  ADD COLUMN IF NOT EXISTS "wms_sync_error" text NOT NULL DEFAULT '';
