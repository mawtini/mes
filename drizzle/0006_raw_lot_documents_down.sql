-- Migration 0006 (DOWN): remove raw lot documents (deletes all uploaded files!)

DROP TABLE IF EXISTS "raw_lot_documents";
