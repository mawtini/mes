-- Migration 0009 (UP): price of each raw material / packaging per month (per kg / pcs).
-- `npm run db:push` makes the same change; this file is for reference / manual use.

CREATE TABLE IF NOT EXISTS "material_prices" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_id" text NOT NULL REFERENCES "users"("uid") ON DELETE CASCADE,
  "material_code" text NOT NULL,
  "month" text NOT NULL,
  "manual_price" double precision,
  "imported_price" double precision,
  "updated_by" text DEFAULT '' NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  CONSTRAINT "material_prices_owner_code_month_unique" UNIQUE("owner_id", "material_code", "month")
);
