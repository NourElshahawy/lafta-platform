-- Reading invoices without a paid service (decision D-COST-001).
--
-- Every uploaded file gets its SHA-256 fingerprint. Within one company the
-- same bytes are read once: a second upload of the same file opens the first
-- one (when the person may see it), and a document with the same bytes reuses
-- an earlier reading by the same reader version instead of reading again. Only
-- documents in branches the person may see are matched, so a fingerprint never
-- tells anyone about a file they could not open.
--
-- Fingerprints never leave their company: ai_documents and ocr_usage are
-- under the same row-level security as every other company table.
--
-- ocr_usage: one row per real reading job. The monthly limit counts these
-- rows, not uploads. A job that never ran (no reader installed) is removed.
--
-- 'processing' marks a document whose reading is running, so two requests
-- never read the same document twice. A job older than ten minutes is
-- treated as crashed and may be taken again by the app.

ALTER TABLE ai_documents ADD COLUMN content_sha256 bytea;
ALTER TABLE ai_documents ADD COLUMN processing_started_at timestamptz;
ALTER TABLE ai_documents NO FORCE ROW LEVEL SECURITY;
UPDATE ai_documents SET content_sha256 = sha256(content);
ALTER TABLE ai_documents FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_documents ALTER COLUMN content_sha256 SET NOT NULL;
ALTER TABLE ai_documents ADD CONSTRAINT ai_documents_sha256_len CHECK (octet_length(content_sha256) = 32);
CREATE INDEX ai_documents_sha_idx ON ai_documents (org_id, content_sha256);

ALTER TABLE ai_documents DROP CONSTRAINT ai_documents_status_check;
ALTER TABLE ai_documents ADD CONSTRAINT ai_documents_status_check
  CHECK (status IN ('uploaded', 'processing', 'read', 'failed', 'posted', 'discarded'));
ALTER TABLE ai_documents ADD CONSTRAINT ai_documents_processing_time
  CHECK (status <> 'processing' OR processing_started_at IS NOT NULL);

GRANT UPDATE (processing_started_at) ON ai_documents TO lafta_app;

CREATE TABLE ocr_usage (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  document_id uuid NOT NULL,
  engine      text NOT NULL CHECK (length(engine) BETWEEN 1 AND 80),
  outcome     text NOT NULL DEFAULT 'running' CHECK (outcome IN ('running', 'read', 'failed')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  FOREIGN KEY (org_id, document_id) REFERENCES ai_documents (org_id, id) ON DELETE CASCADE
);
CREATE INDEX ocr_usage_org_month_idx ON ocr_usage (org_id, created_at);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ocr_usage'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org())', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, DELETE ON ocr_usage TO lafta_app;
GRANT UPDATE (outcome, finished_at) ON ocr_usage TO lafta_app;

-- Notes written without a model say which local writer made them.
COMMENT ON COLUMN analytics_notes.model IS 'who wrote the note: local-summary-v1, or a paid model only when approved';
