-- ERP phase 2, slice A (founder authorization of 2026-11-14, P2-KICKOFF): a cashier sale on
-- credit, with or without a first payment.
--
-- Nothing parallel is built. The sale stays a cashier sale (pos_sales: stock out, cost, revenue,
-- once). What the customer owes is an invoice (the invoices table every other debt already uses,
-- so the ageing list, the customer page and collections read it as they are). Money received is a
-- payment (the payments table), a record of its own, never implied by the sale.
--
--   pos_sales.method     + 'credit': the sale's total is owed (Dr العملاء), not received.
--   invoices.pos_sale_id   the cashier sale an invoice is the debt of (at most one invoice a sale).
--   invoices.due_date      optional. No due date is NOT a missing value to fill: collections fall
--                          back to the issue date when they suggest an order (PH2-COL-DUE-FALLBACK-03).
--   payments.pos_session_id  the till shift a payment was taken in, so the drawer's expected cash
--                          counts it.
--
-- A new permission, sale.credit, separate from payment.collect (P2-PERM-01). It is given to the
-- system roles that already hold every other selling exception (owner, admin) and to no one else:
-- a cashier gets it from the owner, person by person.
ALTER TABLE pos_sales DROP CONSTRAINT pos_sales_method_check;
ALTER TABLE pos_sales ADD CONSTRAINT pos_sales_method_check CHECK (method IN ('cash', 'card', 'credit'));
-- A sale on credit is owed by someone.
ALTER TABLE pos_sales ADD CONSTRAINT pos_sales_credit_customer CHECK (method <> 'credit' OR customer_id IS NOT NULL);

ALTER TABLE invoices ADD COLUMN pos_sale_id uuid;
ALTER TABLE invoices ADD COLUMN due_date date;
ALTER TABLE invoices ADD FOREIGN KEY (org_id, pos_sale_id) REFERENCES pos_sales (org_id, id);
ALTER TABLE invoices ADD UNIQUE (org_id, pos_sale_id);
ALTER TABLE invoices ADD CONSTRAINT invoices_one_source CHECK (num_nonnulls(booking_id, sales_order_id, pos_sale_id) <= 1);
ALTER TABLE invoices ADD CONSTRAINT invoices_due_not_before_issue CHECK (due_date IS NULL OR due_date >= issue_date);

ALTER TABLE payments ADD COLUMN pos_session_id uuid;
ALTER TABLE payments ADD FOREIGN KEY (org_id, pos_session_id) REFERENCES pos_sessions (org_id, id);
CREATE INDEX payments_session_idx ON payments (pos_session_id) WHERE pos_session_id IS NOT NULL;

ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permissions (org_id, role_id, permission)
SELECT r.org_id, r.id, 'sale.credit'
  FROM roles r
 WHERE r.is_system AND r.key IN ('owner', 'admin')
ON CONFLICT DO NOTHING;

ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
