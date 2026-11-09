-- Payment and balance protection.
--
-- Money leaving the cash (1101) or bank (1102) account is checked against
-- that account's book balance (what the ledger says). Going below it needs
-- the payment.overdraw permission, a written reason, and leaves an exception
-- for someone else to review. Whether an overdraft is ever allowed is a
-- company setting, because it is an accountant's decision (open).
--
-- The real bank balance (from the bank statement) is entered by hand and kept
-- next to the book balance, so the difference is visible. It never changes
-- the ledger.

CREATE TABLE funds_settings (
  org_id          uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  -- with_permission: whoever holds payment.overdraw may go below the book
  --   balance with a reason, and it goes to review.
  -- never: nobody may.
  overdraw_policy text NOT NULL DEFAULT 'with_permission' CHECK (overdraw_policy IN ('with_permission', 'never')),
  updated_by      uuid REFERENCES users(id),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE balance_exceptions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  account_code   text NOT NULL CHECK (account_code IN ('1101', '1102')),
  amount         bigint NOT NULL CHECK (amount > 0),
  -- The book balance just before this payment (can already be negative).
  balance_before bigint NOT NULL,
  source_type    text NOT NULL,
  source_id      uuid NOT NULL,
  reason         text NOT NULL CHECK (length(trim(reason)) >= 3),
  created_by     uuid NOT NULL REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  status         text NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'accepted', 'questioned')),
  review_note    text,
  reviewed_by    uuid REFERENCES users(id),
  reviewed_at    timestamptz,
  UNIQUE (org_id, id),
  -- The person who overdrew is not the one who reviews it.
  CHECK (reviewed_by IS NULL OR reviewed_by <> created_by),
  CHECK ((status = 'pending_review') = (reviewed_by IS NULL))
);
CREATE INDEX balance_exceptions_open_idx ON balance_exceptions (org_id) WHERE status = 'pending_review';

CREATE TABLE bank_statement_balances (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  statement_date date NOT NULL,
  -- Piasters, as the bank shows it (can be negative).
  balance        bigint NOT NULL,
  note           text NOT NULL DEFAULT '',
  entered_by     uuid NOT NULL REFERENCES users(id),
  entered_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bank_statement_balances_idx ON bank_statement_balances (org_id, statement_date DESC, entered_at DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['funds_settings', 'balance_exceptions', 'bank_statement_balances'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org())', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON funds_settings TO lafta_app;
GRANT SELECT, INSERT ON balance_exceptions TO lafta_app;
GRANT UPDATE (status, review_note, reviewed_by, reviewed_at) ON balance_exceptions TO lafta_app;
-- A statement balance is written once; a correction is a newer entry.
GRANT SELECT, INSERT ON bank_statement_balances TO lafta_app;

-- A reviewed exception stays as reviewed.
CREATE FUNCTION app_balance_exception_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'pending_review' THEN
    RAISE EXCEPTION 'a reviewed exception cannot be changed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER balance_exceptions_guard BEFORE UPDATE ON balance_exceptions
  FOR EACH ROW EXECUTE FUNCTION app_balance_exception_guard();

-- The owner of every existing company gets payment.overdraw (new companies get it from the app).
ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permissions (org_id, role_id, permission)
SELECT r.org_id, r.id, 'payment.overdraw'
  FROM roles r
 WHERE r.is_system AND r.key = 'owner'
ON CONFLICT DO NOTHING;

ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
