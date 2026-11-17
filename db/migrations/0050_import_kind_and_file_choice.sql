-- ERP phase 3, wave 1, founder direction of 2026-11-17 (before owner acceptance):
--   1. The kind of records (items, customers, suppliers) is SUGGESTED from the column names and
--      CONFIRMED by the person before anything is checked: a guess alone never decides where data
--      goes. A file with no clear suggestion has no kind until the person chooses one.
--   2. A CSV whose encoding is not certain, or a workbook with more than one sheet holding data, is
--      kept as uploaded until the person chooses the encoding (seeing each one's real first rows)
--      or the sheet (from its actual sheet names). Only then are its rows read and the file dropped.
-- Additions only; no existing row changes meaning.

ALTER TABLE import_batches ALTER COLUMN kind DROP NOT NULL;
ALTER TABLE import_batches ADD COLUMN suggested_kind text CHECK (suggested_kind IN ('items', 'customers', 'suppliers'));
ALTER TABLE import_batches ADD COLUMN kind_confirmed boolean NOT NULL DEFAULT false;
-- the file as uploaded, only while the person chooses its encoding or sheet (status 'choosing')
ALTER TABLE import_batches ADD COLUMN raw bytea CHECK (raw IS NULL OR length(raw) <= 5242880);
-- what the person chooses from: each encoding's or sheet's first rows (status 'choosing' only)
ALTER TABLE import_batches ADD COLUMN choices jsonb;

-- Every batch before this migration had its kind chosen by the person on the upload form (there was
-- no suggestion then): it counts as confirmed. The table is FORCE row-level secured, so the backfill
-- lifts FORCE for its own statement and restores it (the owner role would otherwise see no row).
ALTER TABLE import_batches NO FORCE ROW LEVEL SECURITY;
UPDATE import_batches SET kind_confirmed = true WHERE kind IS NOT NULL;
ALTER TABLE import_batches FORCE ROW LEVEL SECURITY;

ALTER TABLE import_batches DROP CONSTRAINT import_batches_status_check;
ALTER TABLE import_batches ADD CONSTRAINT import_batches_status_check CHECK (status IN ('choosing', 'uploaded', 'checked'));
ALTER TABLE import_batches ADD CONSTRAINT import_batches_raw_only_choosing CHECK ((status = 'choosing') = (raw IS NOT NULL));
ALTER TABLE import_batches ADD CONSTRAINT import_batches_checked_kind CHECK (status <> 'checked' OR kind_confirmed);
ALTER TABLE import_batches ADD CONSTRAINT import_batches_confirmed_kind CHECK (NOT kind_confirmed OR kind IS NOT NULL);

GRANT UPDATE (kind, suggested_kind, kind_confirmed, raw, choices, header, row_count, sheet, encoding) ON import_batches TO lafta_app;
