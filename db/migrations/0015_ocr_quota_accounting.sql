-- Decision D-COST-002: how the monthly OCR quota is counted.
--
-- A reading counts once when the engine finished and returned a result, even
-- an incomplete one. An engine that failed, timed out or never ran counts
-- nothing. A reservation ('running') counts while it is fresh, so two
-- requests cannot both take the last place; a reservation left behind by a
-- crash stops counting by itself after ten minutes.
--
-- charged = false marks a reading of a file the company had already paid a
-- reading for (same bytes, in a branch this person cannot open, or by a newer
-- reader version): the job runs, but it uses no quota.

ALTER TABLE ocr_usage ADD COLUMN charged boolean NOT NULL DEFAULT true;
CREATE INDEX ocr_usage_document_idx ON ocr_usage (org_id, document_id);
