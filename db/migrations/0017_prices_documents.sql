-- Item prices with a history, and fixed copies of receipts and invoices.
--
-- 1. Changing an item's sale price needs its own permission (price.manage).
--    Until the pricing policy is decided only the owner and the admin get it.
--    Every change is kept: old price, new price, who, when and why. A change
--    applies to new sales only; sales, quotes and invoices already made keep
--    the price written on them.
-- 2. A receipt and an invoice keep a copy of what was printed on them when
--    they were issued (company, branch, customer, item names, prices, taxes,
--    totals). Renaming an item or a branch later does not change an old
--    document. Documents issued before this migration have no copy; their
--    page says so and shows the current names next to the original amounts.
--    These are internal documents, not official tax e-invoices.

ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permissions (org_id, role_id, permission)
SELECT r.org_id, r.id, 'price.manage'
  FROM roles r
 WHERE r.is_system AND r.key IN ('owner', 'admin')
ON CONFLICT DO NOTHING;

ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;

CREATE TABLE item_price_changes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  item_id    uuid NOT NULL,
  -- NULL for the price the item was created with.
  old_price  bigint CHECK (old_price >= 0),
  new_price  bigint NOT NULL CHECK (new_price >= 0),
  reason     text NOT NULL CHECK (length(trim(reason)) > 0),
  changed_by uuid NOT NULL REFERENCES users(id),
  changed_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, item_id) REFERENCES items (org_id, id)
);
CREATE INDEX item_price_changes_item_idx ON item_price_changes (org_id, item_id, changed_at DESC);

ALTER TABLE item_price_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_price_changes FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON item_price_changes USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());
-- The history is written once and never edited.
GRANT SELECT, INSERT ON item_price_changes TO lafta_app;

ALTER TABLE pos_sales ADD COLUMN snapshot jsonb;
ALTER TABLE invoices ADD COLUMN snapshot jsonb;

-- pos_sales rows are insert-only for the app already. Invoices are updated
-- when paid, so their copy is protected here: once written it never changes.
CREATE FUNCTION app_keep_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.snapshot IS NOT NULL AND NEW.snapshot IS DISTINCT FROM OLD.snapshot THEN
    RAISE EXCEPTION 'the printed copy of an issued document cannot change' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invoices_keep_snapshot BEFORE UPDATE OF snapshot ON invoices
  FOR EACH ROW EXECUTE FUNCTION app_keep_snapshot();
