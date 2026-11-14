-- ERP phase 2, slice B: one receipt for money a customer pays, split over what they owe.
--
-- A receipt is the one record of the money (who paid, how much, how, who took it). Its split is
-- the rows of `payments` that carry its id: one row per invoice, as payments already are, so
-- every reader of payments (the invoice page, the customer page, the dashboard) keeps working.
-- The receipt posts ONE journal entry for its whole amount (Dr cash or bank / Cr receivable);
-- its payment rows point at that entry.
--
-- A receipt is never changed or deleted: the app role may only insert and read it. A wrong
-- receipt is corrected by a linked reversal (slice E), not by editing.
--
-- `suggested` keeps the split the system proposed when the receipt was confirmed, next to the
-- split the person confirmed (the payments), so a later reader can see what was changed.
CREATE TABLE receipts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id        uuid NOT NULL,
  number           text NOT NULL,
  customer_id      uuid NOT NULL,
  amount           bigint NOT NULL CHECK (amount > 0),
  method           text NOT NULL CHECK (method IN ('cash', 'card', 'transfer')),
  received_at      timestamptz NOT NULL DEFAULT now(),
  pos_session_id   uuid,
  suggested        jsonb NOT NULL,
  idempotency_key  text,
  request_hash     text,
  journal_entry_id uuid NOT NULL,
  created_by       uuid NOT NULL REFERENCES users(id),
  FOREIGN KEY (org_id, branch_id)        REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, customer_id)      REFERENCES customers (org_id, id),
  FOREIGN KEY (org_id, pos_session_id)   REFERENCES pos_sessions (org_id, id),
  FOREIGN KEY (org_id, journal_entry_id) REFERENCES journal_entries (org_id, id),
  UNIQUE (org_id, number),
  UNIQUE (org_id, idempotency_key),
  UNIQUE (org_id, id)
);
CREATE INDEX receipts_customer_idx ON receipts (org_id, customer_id, received_at DESC);

ALTER TABLE receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON receipts USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());
GRANT SELECT, INSERT ON receipts TO lafta_app;

ALTER TABLE payments ADD COLUMN receipt_id uuid;
ALTER TABLE payments ADD FOREIGN KEY (org_id, receipt_id) REFERENCES receipts (org_id, id);
CREATE INDEX payments_receipt_idx ON payments (receipt_id) WHERE receipt_id IS NOT NULL;
-- One row per invoice in a receipt: the same invoice is never split twice in one receipt.
CREATE UNIQUE INDEX payments_receipt_invoice_idx ON payments (receipt_id, invoice_id) WHERE receipt_id IS NOT NULL;
