-- P1 integrity fixes of 2026-11-11.
--
-- 1. Notifications remember which permission and branch they were sent for,
--    so they are shown only while the member still holds that permission
--    there (D-ORG-017: an explicit deny wins, also over an old notification).
--    Rows written before this have neither; the app reads their permission
--    from their kind and, having no branch, asks for it in any branch.
-- 2. operation_keys: one row per idempotency key for operations that keep no
--    key of their own (an expense, buying an asset, a stock transfer). The
--    primary key is the database's own guard against applying one twice.
-- 3. A booking that already has an invoice cannot be cancelled or marked
--    no-show directly: the invoice and its entry would be left without a
--    booking behind them. How to settle that (void, refund, tax) is open
--    (Q-BOOK-01), so nothing is reversed here; the change is only refused.
--
-- No row is changed or deleted by this migration.

ALTER TABLE notifications
  ADD COLUMN permission text,
  ADD COLUMN branch_id  uuid,
  ADD CONSTRAINT notifications_branch_fk FOREIGN KEY (org_id, branch_id) REFERENCES branches (org_id, id);

CREATE TABLE operation_keys (
  org_id       uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  scope        text NOT NULL CHECK (scope ~ '^[a-z_.]{2,40}$'),
  key          text NOT NULL CHECK (length(key) BETWEEN 8 AND 100),
  request_hash text NOT NULL,
  result       jsonb NOT NULL,
  created_by   uuid REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, scope, key)
);
ALTER TABLE operation_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE operation_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON operation_keys USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());
-- Written once: a key's first result is never replaced.
GRANT SELECT, INSERT ON operation_keys TO lafta_app;

CREATE FUNCTION bookings_guard_invoiced() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IN ('cancelled', 'no_show') AND OLD.status IS DISTINCT FROM NEW.status
     AND EXISTS (SELECT 1 FROM invoices i WHERE i.org_id = NEW.org_id AND i.booking_id = NEW.id) THEN
    RAISE EXCEPTION 'a booking with an invoice cannot be cancelled or marked no-show before the invoice is settled'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bookings_guard_invoiced BEFORE UPDATE OF status ON bookings
  FOR EACH ROW EXECUTE FUNCTION bookings_guard_invoiced();

-- Counting what unconfirmed online orders hold, per item.
CREATE INDEX store_order_lines_item ON store_order_lines (org_id, item_id);
