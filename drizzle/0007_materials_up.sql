-- Migration 0007 (UP): Raw Materials & Packaging list, DO quantities and pending prices.
-- `npm run db:push` makes the same changes; this file is for reference / manual use.

CREATE TABLE IF NOT EXISTS "materials" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_id" text NOT NULL REFERENCES "users"("uid") ON DELETE cascade,
  "code" text NOT NULL,
  "name" text NOT NULL,
  "category" text NOT NULL,                  -- 'Ingredient' (kg) | 'Packaging' (pcs)
  "material_type" text DEFAULT '' NOT NULL,
  "pack_sizes" jsonb DEFAULT '[]'::jsonb NOT NULL, -- [{"unit":"BOX","quantity":9}]
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "materials_owner_code_unique" UNIQUE ("owner_id", "code")
);

ALTER TABLE "raw_materials" ADD COLUMN IF NOT EXISTS "received_qty" double precision;
ALTER TABLE "raw_materials" ADD COLUMN IF NOT EXISTS "received_unit" text DEFAULT '' NOT NULL;
ALTER TABLE "raw_materials" ADD COLUMN IF NOT EXISTS "pack_size" double precision;
ALTER TABLE "raw_materials" ADD COLUMN IF NOT EXISTS "price_pending" boolean DEFAULT false NOT NULL;
ALTER TABLE "raw_materials" ADD COLUMN IF NOT EXISTS "invoice_number" text DEFAULT '' NOT NULL;
