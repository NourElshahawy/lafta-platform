-- ERP phase 2, review: an ordinary cashier sale saved as a draft and resumed later.
--
-- Until now a draft existed only behind a request for a manager's approval. A seller can now
-- put a sale aside (the customer went to get money, another customer is waiting) and come back
-- to it. A saved draft is not a sale: no stock moves or is reserved, no number is taken, no
-- entry is posted and no debt exists until the seller confirms the sale, with the rights and
-- the prices of that moment.
--
--   operation_drafts.purpose     'approval' (as before: a draft behind a manager's request) or
--                                'hold' (a seller's own saved sale).
--   operation_drafts.expires_at  until when a held draft may be resumed. After that it is no
--                                longer offered or sellable. Rows are kept, not purged.
--
-- A held draft can never be put behind an approval request: an approval is bound to a draft it
-- was raised for, with its own priced lines, not to a basket somebody saved earlier.
ALTER TABLE operation_drafts ADD COLUMN purpose text NOT NULL DEFAULT 'approval' CHECK (purpose IN ('approval', 'hold'));
ALTER TABLE operation_drafts ADD COLUMN expires_at timestamptz;
ALTER TABLE operation_drafts ADD CONSTRAINT operation_drafts_hold CHECK (purpose <> 'hold' OR (kind = 'sale' AND expires_at IS NOT NULL));
CREATE INDEX operation_drafts_hold_idx ON operation_drafts (org_id, created_by, updated_at DESC) WHERE purpose = 'hold' AND status = 'open';

CREATE FUNCTION app_draft_purpose_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'approval_requests' THEN
    IF EXISTS (SELECT 1 FROM operation_drafts d WHERE d.id = NEW.draft_id AND d.purpose = 'hold') THEN
      RAISE EXCEPTION 'a saved sale draft cannot be put behind an approval request' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  -- operation_drafts: what a draft is for, who made it and where never change.
  IF NEW.purpose <> OLD.purpose OR NEW.created_by <> OLD.created_by OR NEW.branch_id <> OLD.branch_id OR NEW.kind <> OLD.kind THEN
    RAISE EXCEPTION 'what a draft is for, whose it is and where it is cannot change' USING ERRCODE = '23514';
  END IF;
  -- A draft that became a sale, or was discarded, is finished.
  IF OLD.status <> 'open' AND (NEW.status <> OLD.status OR NEW.payload <> OLD.payload OR NEW.result_id IS DISTINCT FROM OLD.result_id) THEN
    RAISE EXCEPTION 'a finished draft cannot change' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER approval_requests_no_hold BEFORE INSERT ON approval_requests
  FOR EACH ROW EXECUTE FUNCTION app_draft_purpose_guard();
CREATE TRIGGER operation_drafts_guard BEFORE UPDATE ON operation_drafts
  FOR EACH ROW EXECUTE FUNCTION app_draft_purpose_guard();
