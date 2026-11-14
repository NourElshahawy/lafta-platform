-- ERP phase 2, review: correcting an issued invoice when no goods come back.
--
-- An issued invoice is never edited or deleted. A return (migration 0019, 0034) is for goods a
-- customer brings back. This is for the other case: the invoice itself is wrong. It is corrected
-- by a linked credit note of its own kind, by someone who holds invoice.adjust (owner only by
-- default, PROPOSED), with a written reason. Two kinds, chosen by what really happened to the goods:
--
--   not_delivered  the invoice was issued by mistake and the goods never left the shop. The whole
--                  invoice is cancelled and the goods go back on the shelf at the cost they left
--                  with: they are in the shop.
--   value          the amount was wrong and the goods stay with the customer. The invoice is
--                  reduced by an amount. Stock and cost of sales are NOT touched: nothing came back.
--
-- The credit note first settles what is still owed on the invoice; what is above that is money
-- the customer already paid for it, given back in the same step: in cash from the till's drawer,
-- by transfer, or kept as their purchase credit when they agree.
--
--   invoice_adjustments     the credit note: insert and read only.
--   payments.method         + 'adjustment': a correction put on an invoice. A settlement, not money.
--   customer_credit_moves   + kind 'adjusted' (money owed back kept as credit, with the consent).
--   invoice.adjust          the permission.
CREATE TABLE invoice_adjustments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id        uuid NOT NULL,
  invoice_id       uuid NOT NULL,
  number           text NOT NULL,
  kind             text NOT NULL CHECK (kind IN ('not_delivered', 'value')),
  reason           text NOT NULL CHECK (length(btrim(reason)) >= 5),
  subtotal         bigint NOT NULL CHECK (subtotal >= 0),
  tax              bigint NOT NULL CHECK (tax >= 0),
  total            bigint NOT NULL CHECK (total > 0 AND total = subtotal + tax),
  -- Cost of the goods put back on the shelf (not_delivered only).
  cost_restored    bigint NOT NULL DEFAULT 0 CHECK (cost_restored >= 0),
  -- The part that settled what was owed on the invoice; the rest went back to the customer.
  settled          bigint NOT NULL CHECK (settled >= 0 AND settled <= total),
  back_as          text CHECK (back_as IN ('cash', 'transfer', 'customer_credit')),
  consent          jsonb,
  -- The open shift whose drawer cash given back came out of.
  pos_session_id   uuid,
  journal_entry_id uuid NOT NULL,
  snapshot         jsonb NOT NULL,
  idempotency_key  text,
  request_hash     text,
  created_by       uuid NOT NULL REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  logo_id          uuid,
  identity_kept    boolean NOT NULL DEFAULT false,
  FOREIGN KEY (org_id, branch_id)        REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, invoice_id)       REFERENCES invoices (org_id, id),
  FOREIGN KEY (org_id, pos_session_id)   REFERENCES pos_sessions (org_id, id),
  FOREIGN KEY (org_id, journal_entry_id) REFERENCES journal_entries (org_id, id),
  FOREIGN KEY (org_id, logo_id)          REFERENCES company_logos (org_id, id),
  CHECK ((settled < total) = (back_as IS NOT NULL)),
  CHECK (back_as IS DISTINCT FROM 'customer_credit' OR consent IS NOT NULL),
  CHECK (pos_session_id IS NULL OR back_as = 'cash'),
  CHECK (kind = 'not_delivered' OR cost_restored = 0),
  CHECK (identity_kept OR logo_id IS NULL),
  UNIQUE (org_id, number),
  UNIQUE (org_id, idempotency_key),
  UNIQUE (org_id, id)
);
CREATE INDEX invoice_adjustments_invoice_idx ON invoice_adjustments (org_id, invoice_id);
-- An invoice is cancelled as not delivered once.
CREATE UNIQUE INDEX invoice_adjustments_cancel_once ON invoice_adjustments (invoice_id) WHERE kind = 'not_delivered';

ALTER TABLE invoice_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_adjustments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON invoice_adjustments USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());
GRANT SELECT, INSERT ON invoice_adjustments TO lafta_app;
-- It keeps the logo it was issued with, like every other document (migration 0036).
CREATE TRIGGER invoice_adjustments_identity BEFORE INSERT OR UPDATE ON invoice_adjustments
  FOR EACH ROW EXECUTE FUNCTION app_stamp_identity();

ALTER TABLE payments DROP CONSTRAINT payments_method_check;
ALTER TABLE payments ADD CONSTRAINT payments_method_check CHECK (method IN ('cash', 'card', 'transfer', 'customer_credit', 'return', 'adjustment'));

ALTER TABLE customer_credit_moves ADD COLUMN adjustment_id uuid;
ALTER TABLE customer_credit_moves ADD FOREIGN KEY (org_id, adjustment_id) REFERENCES invoice_adjustments (org_id, id);
ALTER TABLE customer_credit_moves ADD UNIQUE (org_id, adjustment_id);
ALTER TABLE customer_credit_moves DROP CONSTRAINT customer_credit_moves_kind_check;
ALTER TABLE customer_credit_moves ADD CONSTRAINT customer_credit_moves_kind_check CHECK (kind IN ('kept', 'applied', 'returned', 'reversed', 'adjusted'));
ALTER TABLE customer_credit_moves DROP CONSTRAINT customer_credit_moves_source;
ALTER TABLE customer_credit_moves ADD CONSTRAINT customer_credit_moves_source CHECK (
     (kind = 'kept'     AND amount > 0 AND num_nonnulls(receipt_id, pos_sale_id, return_id, reversal_id, adjustment_id) = 1 AND receipt_id IS NOT NULL)
  OR (kind = 'applied'  AND amount < 0 AND num_nonnulls(receipt_id, pos_sale_id, return_id, reversal_id, adjustment_id) = 1 AND pos_sale_id IS NOT NULL)
  OR (kind = 'returned' AND amount > 0 AND num_nonnulls(receipt_id, pos_sale_id, return_id, reversal_id, adjustment_id) = 1 AND return_id IS NOT NULL AND consent IS NOT NULL)
  OR (kind = 'reversed' AND amount < 0 AND num_nonnulls(receipt_id, pos_sale_id, return_id, reversal_id, adjustment_id) = 1 AND reversal_id IS NOT NULL)
  OR (kind = 'adjusted' AND amount > 0 AND num_nonnulls(receipt_id, pos_sale_id, return_id, reversal_id, adjustment_id) = 1 AND adjustment_id IS NOT NULL AND consent IS NOT NULL));

ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;
INSERT INTO role_permissions (org_id, role_id, permission)
SELECT r.org_id, r.id, 'invoice.adjust' FROM roles r WHERE r.is_system AND r.key = 'owner'
ON CONFLICT DO NOTHING;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
