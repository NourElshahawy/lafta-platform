-- 0025 Branch scope of saved analytics summaries (D-REPORT-SCOPE-001).
-- A person sees analytics only for the branches where they hold reports.view,
-- so a saved summary must remember which branches its numbers covered.
--   branch_scope IS NULL  = the whole company (company-wide reports.view).
--   branch_scope = {ids}  = exactly those branches, sorted, no duplicates.
-- Notes written before this migration were all computed from whole-company
-- numbers, so they keep NULL and stay visible only to company-wide viewers.
-- No row is changed or deleted, so no backfill and no NO FORCE is needed.
ALTER TABLE analytics_notes ADD COLUMN branch_scope uuid[];
ALTER TABLE analytics_notes ADD CONSTRAINT analytics_notes_scope_not_empty
  CHECK (branch_scope IS NULL OR cardinality(branch_scope) > 0);

-- Every id in the scope must be a branch of the same company, and the list is
-- kept sorted and unique so two notes of the same scope compare equal.
-- The function runs as the caller: the app role sees only its own company's
-- branches (row level security), so a foreign branch id can never pass.
CREATE FUNCTION analytics_notes_check_scope() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  known uuid[];
BEGIN
  IF NEW.branch_scope IS NULL THEN RETURN NEW; END IF;
  SELECT array_agg(b.id ORDER BY b.id) INTO known
    FROM branches b WHERE b.org_id = NEW.org_id AND b.id = ANY (NEW.branch_scope);
  IF known IS NULL OR known <> NEW.branch_scope THEN
    RAISE EXCEPTION 'analytics note scope must be a sorted list of distinct branches of the same company'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER analytics_notes_scope BEFORE INSERT OR UPDATE ON analytics_notes
  FOR EACH ROW EXECUTE FUNCTION analytics_notes_check_scope();

CREATE INDEX analytics_notes_latest ON analytics_notes (org_id, created_at DESC);
