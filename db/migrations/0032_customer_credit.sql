-- ERP phase 2, slice C: a customer's purchase credit.
--
-- When a customer pays more than everything they owe, the excess may be kept for them as credit
-- against later purchases, ONLY if they agree then (PH2-COL-CREDIT-NO-CASHOUT-07). It is money
-- the shop owes the customer in goods: a liability, never income. It is used on a later sale in
-- whole or in part, after an explicit confirmation by someone who may collect
-- (PH2-COL-CREDIT-USE-05, -PARTIAL-06, -PERM-08). There is no routine cash-out.
--
--   accounts 2104           «رصيد مشتريات للعملاء», a liability, for every company.
--   customer_credit_moves   every addition (+) and use (−), each with its source; insert-only.
--                           A customer's balance is the sum, and can never go below zero.
--   receipts.credit_kept    the part of a receipt kept as credit, with the consent recorded.
--   pos_sales.credit_applied  the part of a sale settled from the customer's credit (no cash).
--   payments.method         + 'customer_credit': credit put on an invoice. It is a settlement of
--                           the invoice, not money received.
ALTER TABLE accounts NO FORCE ROW LEVEL SECURITY;
ALTER TABLE organizations NO FORCE ROW LEVEL SECURITY;
INSERT INTO accounts (org_id, code, name_ar, name_en, type)
SELECT o.id, '2104', 'رصيد مشتريات للعملاء', 'Customer purchase credit', 'liability'
  FROM organizations o
ON CONFLICT (org_id, code) DO NOTHING;
ALTER TABLE accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;

ALTER TABLE receipts ADD COLUMN credit_kept bigint NOT NULL DEFAULT 0 CHECK (credit_kept >= 0 AND credit_kept < amount);
-- Who recorded the customer's agreement, when, and the words shown to them. Required with a kept excess.
ALTER TABLE receipts ADD COLUMN consent jsonb;
ALTER TABLE receipts ADD CONSTRAINT receipts_credit_needs_consent CHECK (credit_kept = 0 OR consent IS NOT NULL);

ALTER TABLE pos_sales ADD COLUMN credit_applied bigint NOT NULL DEFAULT 0 CHECK (credit_applied >= 0 AND credit_applied <= total);
ALTER TABLE pos_sales ADD CONSTRAINT pos_sales_credit_applied_customer CHECK (credit_applied = 0 OR customer_id IS NOT NULL);

ALTER TABLE payments DROP CONSTRAINT payments_method_check;
ALTER TABLE payments ADD CONSTRAINT payments_method_check CHECK (method IN ('cash', 'card', 'transfer', 'customer_credit'));

CREATE TABLE customer_credit_moves (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id        uuid NOT NULL,
  customer_id      uuid NOT NULL,
  -- Piasters: above zero when credit is kept for the customer, below zero when it is used.
  amount           bigint NOT NULL CHECK (amount <> 0),
  kind             text NOT NULL CHECK (kind IN ('kept', 'applied')),
  receipt_id       uuid,
  pos_sale_id      uuid,
  journal_entry_id uuid NOT NULL,
  created_by       uuid NOT NULL REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id)        REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, customer_id)      REFERENCES customers (org_id, id),
  FOREIGN KEY (org_id, receipt_id)       REFERENCES receipts (org_id, id),
  FOREIGN KEY (org_id, pos_sale_id)      REFERENCES pos_sales (org_id, id),
  FOREIGN KEY (org_id, journal_entry_id) REFERENCES journal_entries (org_id, id),
  -- Kept credit comes from a receipt; used credit goes to a sale. Each source once.
  CHECK ((kind = 'kept' AND amount > 0 AND receipt_id IS NOT NULL AND pos_sale_id IS NULL)
      OR (kind = 'applied' AND amount < 0 AND pos_sale_id IS NOT NULL AND receipt_id IS NULL)),
  UNIQUE (org_id, receipt_id),
  UNIQUE (org_id, pos_sale_id)
);
CREATE INDEX customer_credit_customer_idx ON customer_credit_moves (org_id, customer_id);

ALTER TABLE customer_credit_moves ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_credit_moves FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON customer_credit_moves USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());
GRANT SELECT, INSERT ON customer_credit_moves TO lafta_app;

-- The balance can never go below zero, whatever the application does.
CREATE FUNCTION app_customer_credit_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE balance bigint;
BEGIN
  SELECT COALESCE(sum(amount), 0) INTO balance FROM customer_credit_moves WHERE org_id = NEW.org_id AND customer_id = NEW.customer_id;
  IF balance < 0 THEN
    RAISE EXCEPTION 'a customer''s purchase credit cannot go below zero' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER customer_credit_not_negative AFTER INSERT ON customer_credit_moves
  FOR EACH ROW EXECUTE FUNCTION app_customer_credit_guard();
