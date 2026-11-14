-- ERP phase 2, review: reversing a collection receipt that was recorded wrongly.
--
-- A receipt is never edited or deleted. A wrong one (the wrong customer, the wrong amount, money
-- that was never taken) is undone by ONE linked reversal, by someone who holds a right of its own
-- (receipt.reverse; taking money, payment.collect, does not give it), with a written reason:
--
--   receipt_reversals        the reversal: which receipt, why, who, when, its own number and its
--                            own journal entry (the receipt's entry mirrored). One per receipt,
--                            enforced here. Insert and read only.
--   payments.reversal_id     the receipt's split rows stay; they are marked as undone by this
--                            reversal and no longer count on their invoices. Nothing negative is
--                            written on an invoice.
--   customer_credit_moves    + kind 'reversed': credit the receipt kept for the customer is taken
--                            back (only while the customer still has it).
--   receipt.reverse          the permission. Given to the owner role only (PROPOSED default).
CREATE TABLE receipt_reversals (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id            uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id         uuid NOT NULL,
  receipt_id        uuid NOT NULL,
  number            text NOT NULL,
  reason            text NOT NULL CHECK (length(btrim(reason)) >= 5),
  amount            bigint NOT NULL CHECK (amount > 0),
  credit_taken_back bigint NOT NULL DEFAULT 0 CHECK (credit_taken_back >= 0 AND credit_taken_back < amount),
  -- The open shift whose drawer the cash was taken back out of (a cash receipt put in a drawer).
  pos_session_id    uuid,
  journal_entry_id  uuid NOT NULL,
  idempotency_key   text,
  created_by        uuid NOT NULL REFERENCES users(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id)        REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, receipt_id)       REFERENCES receipts (org_id, id),
  FOREIGN KEY (org_id, pos_session_id)   REFERENCES pos_sessions (org_id, id),
  FOREIGN KEY (org_id, journal_entry_id) REFERENCES journal_entries (org_id, id),
  UNIQUE (org_id, receipt_id),
  UNIQUE (org_id, number),
  UNIQUE (org_id, idempotency_key),
  UNIQUE (org_id, id)
);
ALTER TABLE receipt_reversals ENABLE ROW LEVEL SECURITY;
ALTER TABLE receipt_reversals FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON receipt_reversals USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());
GRANT SELECT, INSERT ON receipt_reversals TO lafta_app;

ALTER TABLE payments ADD COLUMN reversal_id uuid;
ALTER TABLE payments ADD FOREIGN KEY (org_id, reversal_id) REFERENCES receipt_reversals (org_id, id);
-- Only a row of a receipt can be undone by a receipt's reversal, and once undone it stays so.
ALTER TABLE payments ADD CONSTRAINT payments_reversal_of_receipt CHECK (reversal_id IS NULL OR receipt_id IS NOT NULL);
CREATE FUNCTION app_payment_reversal_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.reversal_id IS NOT NULL AND NEW.reversal_id IS DISTINCT FROM OLD.reversal_id THEN
    RAISE EXCEPTION 'a reversed payment row stays reversed' USING ERRCODE = '23514';
  END IF;
  IF NEW.reversal_id IS NOT NULL AND OLD.reversal_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM receipt_reversals v WHERE v.id = NEW.reversal_id AND v.receipt_id = NEW.receipt_id) THEN
    RAISE EXCEPTION 'a payment row is reversed only by the reversal of its own receipt' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payments_reversal_guard BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION app_payment_reversal_guard();

ALTER TABLE customer_credit_moves ADD COLUMN reversal_id uuid;
ALTER TABLE customer_credit_moves ADD FOREIGN KEY (org_id, reversal_id) REFERENCES receipt_reversals (org_id, id);
ALTER TABLE customer_credit_moves ADD UNIQUE (org_id, reversal_id);
ALTER TABLE customer_credit_moves DROP CONSTRAINT customer_credit_moves_kind_check;
ALTER TABLE customer_credit_moves ADD CONSTRAINT customer_credit_moves_kind_check CHECK (kind IN ('kept', 'applied', 'returned', 'reversed'));
ALTER TABLE customer_credit_moves DROP CONSTRAINT customer_credit_moves_source;
ALTER TABLE customer_credit_moves ADD CONSTRAINT customer_credit_moves_source CHECK (
     (kind = 'kept'     AND amount > 0 AND receipt_id IS NOT NULL AND pos_sale_id IS NULL AND return_id IS NULL AND reversal_id IS NULL)
  OR (kind = 'applied'  AND amount < 0 AND pos_sale_id IS NOT NULL AND receipt_id IS NULL AND return_id IS NULL AND reversal_id IS NULL)
  OR (kind = 'returned' AND amount > 0 AND return_id IS NOT NULL AND receipt_id IS NULL AND pos_sale_id IS NULL AND reversal_id IS NULL AND consent IS NOT NULL)
  OR (kind = 'reversed' AND amount < 0 AND reversal_id IS NOT NULL AND receipt_id IS NULL AND pos_sale_id IS NULL AND return_id IS NULL));

-- Journal sources of the two linked corrections of phase 2 (the second is used by migration 0038).
ALTER TABLE journal_entries DROP CONSTRAINT journal_entries_source_type_check;
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_source_type_check CHECK (source_type IN (
  'invoice', 'payment', 'manual', 'goods_receipt', 'vendor_bill', 'supplier_payment', 'delivery', 'stock_adjustment',
  'pos_sale', 'pos_close', 'payroll', 'payroll_payment', 'mo_start', 'mo_complete', 'fixed_asset', 'depreciation',
  'maintenance_part', 'expense', 'return', 'refund', 'receipt_reversal', 'invoice_adjustment'
));

ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;
INSERT INTO role_permissions (org_id, role_id, permission)
SELECT r.org_id, r.id, 'receipt.reverse' FROM roles r WHERE r.is_system AND r.key = 'owner'
ON CONFLICT DO NOTHING;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
