-- ERP phase 2, slice D: a saved draft, and a manager's approval of ONE exact operation.
--
-- A cashier who lacks the right to sell on credit, to take a payment or to use a customer's
-- purchase credit may prepare the operation and ask a manager to approve that one operation
-- (P2-APPROVAL-01). Nothing is posted by the request: a draft and a request are not a sale, a
-- debt or a payment. The manager decides from their own account. An approval:
--   - is for one draft at one revision, bound by a hash of everything that matters (who asked,
--     the branch, the customer, the items, the amounts, the terms);
--   - gives no permission to anyone: the cashier's rights are what they were;
--   - is used once, by the person who asked, before it expires; any change to the draft cancels it.
--
-- operation_drafts   the operation as prepared: `payload` is the exact request that will run,
--                    `summary` is what a reviewer reads. kind: 'sale' or 'collection'.
-- approval_requests  one request per draft revision: who asked, what rights it needs, the hash it
--                    is bound to, who decided, when it ends, and when it was used.
--
-- The app role may insert and update these rows (their states move), never delete them.
CREATE TABLE operation_drafts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id   uuid NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('sale', 'collection')),
  revision    integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  payload     jsonb NOT NULL,
  summary     jsonb NOT NULL,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'executed', 'discarded')),
  -- The cashier sale or the receipt it became.
  result_id   uuid,
  created_by  uuid NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id) REFERENCES branches (org_id, id),
  CHECK ((status = 'executed') = (result_id IS NOT NULL)),
  UNIQUE (org_id, id)
);
CREATE INDEX operation_drafts_owner_idx ON operation_drafts (org_id, created_by, created_at DESC);

CREATE TABLE approval_requests (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id      uuid NOT NULL,
  draft_id       uuid NOT NULL,
  draft_revision integer NOT NULL,
  requested_by   uuid NOT NULL REFERENCES users(id),
  -- The rights the requester lacks for this operation; each is judged on its own.
  needs          text[] NOT NULL CHECK (cardinality(needs) > 0),
  bound_hash     text NOT NULL,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled', 'used')),
  decided_by     uuid REFERENCES users(id),
  decided_at     timestamptz,
  note           text NOT NULL DEFAULT '',
  -- Pending: until when a decision may be made. Approved: until when it may be used.
  expires_at     timestamptz NOT NULL,
  used_at        timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id) REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, draft_id)  REFERENCES operation_drafts (org_id, id),
  -- Nobody approves their own request, and a decision has an author and a time.
  CHECK (decided_by IS NULL OR decided_by <> requested_by),
  CHECK ((status IN ('approved', 'rejected', 'used')) = (decided_by IS NOT NULL AND decided_at IS NOT NULL) OR status = 'cancelled'),
  CHECK ((status = 'used') = (used_at IS NOT NULL)),
  UNIQUE (org_id, id)
);
CREATE INDEX approval_requests_branch_idx ON approval_requests (org_id, branch_id, status, created_at DESC);
-- One live request per draft: a second one cannot be raised while one is pending or approved.
CREATE UNIQUE INDEX approval_requests_live_idx ON approval_requests (draft_id) WHERE status IN ('pending', 'approved');

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['operation_drafts', 'approval_requests'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org())', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON operation_drafts, approval_requests TO lafta_app;

-- A used approval is final, and what it was bound to never changes after it is raised.
CREATE FUNCTION app_approval_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status IN ('used', 'rejected', 'cancelled') THEN
    RAISE EXCEPTION 'a finished approval request cannot change' USING ERRCODE = '23514';
  END IF;
  IF NEW.bound_hash <> OLD.bound_hash OR NEW.draft_id <> OLD.draft_id OR NEW.draft_revision <> OLD.draft_revision
     OR NEW.requested_by <> OLD.requested_by OR NEW.needs <> OLD.needs OR NEW.branch_id <> OLD.branch_id THEN
    RAISE EXCEPTION 'what an approval request is bound to cannot change' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER approval_requests_guard BEFORE UPDATE ON approval_requests
  FOR EACH ROW EXECUTE FUNCTION app_approval_guard();
