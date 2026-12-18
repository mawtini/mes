-- Migration 0006 (UP): Delivery Order / Invoice / Certificate of Analysis files on raw lots.
-- Files are stored in the database (bytea), so the normal pg_dump backup includes them.
-- `npm run db:push` creates the same table; this file is for reference / manual use.

CREATE TABLE IF NOT EXISTS "raw_lot_documents" (
  "id" text PRIMARY KEY NOT NULL,
  "owner_id" text NOT NULL REFERENCES "users"("uid") ON DELETE cascade,
  "lot_id" text NOT NULL REFERENCES "raw_materials"("id") ON DELETE cascade,
  "doc_type" text NOT NULL,          -- 'DO' | 'INVOICE' | 'COA'
  "file_name" text NOT NULL,
  "mime_type" text NOT NULL,         -- application/pdf, image/png, image/jpeg
  "size_bytes" integer NOT NULL,     -- max 10 MB
  "data" bytea NOT NULL,
  "uploaded_by" text DEFAULT '' NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
