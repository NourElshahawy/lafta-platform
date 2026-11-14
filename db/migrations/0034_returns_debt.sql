-- ERP phase 2, slice E: a return of a sale that is still owed reduces the debt first.
--
-- A posted customer return used to credit all of its value to «مستحق للعملاء عن مرتجعات»
-- (money to give back). For an invoice that is not fully paid that would hand back money the
-- customer never paid. Now (PH2-INV-ADJUST-09, P2-OP-03): the credit note first settles what is
-- still owed on its invoice; only what is left is owed back to the customer, to be refunded by an
-- authorized person, or kept as purchase credit when the customer agrees. Nothing is edited:
-- the invoice, its payments and the return stay as issued, each with its own linked record.
--
--   return_documents.settled   the part of the return that settled the invoice's debt.
--   return_documents.credited  the part kept as the customer's purchase credit, with consent.
--   payments.method + 'return' a credit note put on an invoice: a settlement, not money.
--   customer_credit_moves      + kind 'returned' (from a return, with the consent recorded).
ALTER TABLE return_documents ADD COLUMN settled bigint NOT NULL DEFAULT 0 CHECK (settled >= 0);
ALTER TABLE return_documents ADD COLUMN credited bigint NOT NULL DEFAULT 0 CHECK (credited >= 0);
ALTER TABLE return_documents ADD CONSTRAINT return_documents_money_out CHECK (settled + refunded + credited <= total);

ALTER TABLE payments DROP CONSTRAINT payments_method_check;
ALTER TABLE payments ADD CONSTRAINT payments_method_check CHECK (method IN ('cash', 'card', 'transfer', 'customer_credit', 'return'));

ALTER TABLE customer_credit_moves ADD COLUMN return_id uuid;
ALTER TABLE customer_credit_moves ADD COLUMN consent jsonb;
ALTER TABLE customer_credit_moves ADD FOREIGN KEY (org_id, return_id) REFERENCES return_documents (org_id, id);
ALTER TABLE customer_credit_moves ADD UNIQUE (org_id, return_id);
ALTER TABLE customer_credit_moves DROP CONSTRAINT customer_credit_moves_kind_check;
ALTER TABLE customer_credit_moves ADD CONSTRAINT customer_credit_moves_kind_check CHECK (kind IN ('kept', 'applied', 'returned'));
ALTER TABLE customer_credit_moves DROP CONSTRAINT customer_credit_moves_check;
-- Each move has exactly one source of its own kind; credit from a return carries the customer's consent.
ALTER TABLE customer_credit_moves ADD CONSTRAINT customer_credit_moves_source CHECK (
     (kind = 'kept'     AND amount > 0 AND receipt_id IS NOT NULL AND pos_sale_id IS NULL AND return_id IS NULL)
  OR (kind = 'applied'  AND amount < 0 AND pos_sale_id IS NOT NULL AND receipt_id IS NULL AND return_id IS NULL)
  OR (kind = 'returned' AND amount > 0 AND return_id IS NOT NULL AND receipt_id IS NULL AND pos_sale_id IS NULL AND consent IS NOT NULL));
