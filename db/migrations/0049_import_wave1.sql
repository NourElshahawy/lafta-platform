-- ERP phase 3, wave 1: importing items, customers and suppliers from a file (CSV, XLSX), and the
-- barcodes of an item (P3-DATA-IMPORT-001..007; docs/architecture/LAFTA_ARCHITECTURE_IMPORT_WAVE1.md).
-- Only new tables: no existing table, row or posted figure changes. No stock, no balance, no entry.
--
-- 1. item_barcodes (P3-DATA-IMPORT-007, CONFIRMED). Within one company a barcode identifies exactly
--    ONE item; an item may have several barcodes; each barcode names the selling or packaging unit it
--    is printed on (a label: «قطعة», «كرتونة»). No conversion between units is stored or implied
--    (how many pieces a carton holds is not decided: Q-P3-UNIT-01). No cross-company uniqueness.
--    Written once, never updated or deleted by the app.
-- 2. import_batches / import_rows: an uploaded file kept as rows to map, check, review and import.
--    A row's outcome is final once written: the database refuses to change a row whose result is
--    recorded, so a row is never applied twice, whoever writes.

CREATE TABLE item_barcodes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  item_id     uuid NOT NULL,
  -- exactly as printed: Latin letters, digits and - _ . (no space, no hidden character, no Arabic digit)
  barcode     text NOT NULL CHECK (barcode ~ '^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$'),
  unit        text NOT NULL CHECK (length(btrim(unit)) BETWEEN 1 AND 30 AND unit = btrim(unit)),
  created_by  uuid NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  import_row_id uuid,
  UNIQUE (org_id, barcode),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, item_id) REFERENCES items (org_id, id)
);
CREATE INDEX item_barcodes_item ON item_barcodes (org_id, item_id);
ALTER TABLE item_barcodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_barcodes FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON item_barcodes USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());
GRANT SELECT, INSERT ON item_barcodes TO lafta_app;

CREATE TABLE import_batches (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('items', 'customers', 'suppliers')),
  created_by  uuid NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  file_name   text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 200),
  file_sha256 text NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  file_bytes  integer NOT NULL CHECK (file_bytes > 0),
  file_format text NOT NULL CHECK (file_format IN ('csv', 'xlsx')),
  sheet       text,
  encoding    text,
  header      jsonb NOT NULL,
  row_count   integer NOT NULL CHECK (row_count >= 0),
  mapping     jsonb,
  -- uploaded: rows kept, not checked; checked: every row has a state; the file is never re-read.
  status      text NOT NULL DEFAULT 'uploaded' CHECK (status IN ('uploaded', 'checked')),
  checked_at  timestamptz,
  -- set by the first row imported: from then on the mapping and the checks are frozen
  started_at  timestamptz,
  UNIQUE (org_id, id)
);
CREATE INDEX import_batches_org ON import_batches (org_id, created_at DESC);
ALTER TABLE import_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_batches FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON import_batches USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());
GRANT SELECT, INSERT ON import_batches TO lafta_app;
GRANT UPDATE (mapping, status, checked_at, started_at) ON import_batches TO lafta_app;

CREATE TABLE import_rows (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL,
  batch_id    uuid NOT NULL,
  row_no      integer NOT NULL CHECK (row_no >= 1),        -- the line in the file
  cells       jsonb NOT NULL,                              -- [[type, text] | null, ...] as read
  data        jsonb,                                       -- the values read through the mapping
  state       text NOT NULL DEFAULT 'pending' CHECK (state IN (
                'pending',     -- not checked yet
                'invalid',     -- a value could not be read: never imported
                'conflict',    -- codes point at different records, or repeat in the file: never imported
                'new',         -- nothing like it exists: may be created
                'possible',    -- something similar exists: same / different / later
                'existing',    -- the same record exists and the file differs: update or skip
                'unchanged',   -- the same record exists, nothing to change
                'imported', 'updated', 'skipped')),          -- final outcomes
  issues      jsonb NOT NULL DEFAULT '[]',
  match_id    uuid,                                        -- the existing record (existing / unchanged)
  candidates  jsonb NOT NULL DEFAULT '[]',                 -- possible matches: [{id} | {row}]
  snapshot    jsonb,                                       -- the existing record as reviewed (compared at commit)
  decision    text CHECK (decision IN ('create', 'update', 'skip', 'later')),
  decided_by  uuid REFERENCES users(id),
  decided_at  timestamptz,
  result_id   uuid,                                        -- the record created or updated
  done_at     timestamptz,
  UNIQUE (batch_id, row_no),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, batch_id) REFERENCES import_batches (org_id, id),
  CHECK ((state IN ('imported', 'updated', 'skipped')) = (done_at IS NOT NULL)),
  CHECK (state NOT IN ('imported', 'updated') OR result_id IS NOT NULL),
  CHECK (decision IS NULL OR (decided_by IS NOT NULL AND decided_at IS NOT NULL))
);
CREATE INDEX import_rows_batch_state ON import_rows (batch_id, state);
ALTER TABLE import_rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_rows FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON import_rows USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());
GRANT SELECT, INSERT ON import_rows TO lafta_app;
GRANT UPDATE (data, state, issues, match_id, candidates, snapshot, decision, decided_by, decided_at, result_id, done_at) ON import_rows TO lafta_app;

-- A row's outcome is final: once done, nothing about it changes again, whoever writes.
CREATE OR REPLACE FUNCTION app_import_row_final() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.done_at IS NOT NULL THEN
    RAISE EXCEPTION 'import row % already has its outcome (%)', OLD.row_no, OLD.state USING ERRCODE = '23514';
  END IF;
  IF NEW.batch_id IS DISTINCT FROM OLD.batch_id OR NEW.row_no IS DISTINCT FROM OLD.row_no OR NEW.cells IS DISTINCT FROM OLD.cells THEN
    RAISE EXCEPTION 'an import row keeps the cells it was read with' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER import_row_final BEFORE UPDATE ON import_rows FOR EACH ROW EXECUTE FUNCTION app_import_row_final();
