-- Fixes from the electrical shop flow check (2026-11-09).
--
-- 1. Separate permissions for changing a sale price and for giving a
--    discount. Until the discount policy is decided, only the owner and the
--    admin get them; anyone else needs an explicit exception.
-- 2. A fingerprint of the original request next to every idempotency key,
--    so the same key with different content is refused instead of silently
--    returning the first result.
-- 3. Supplier invoice numbers compared without letter case or spaces. The
--    unique index is created only when the existing bills have no such
--    duplicates; nothing old is changed or merged. The app checks the same
--    rule under a lock either way.

ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;

INSERT INTO role_permissions (org_id, role_id, permission)
SELECT r.org_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES
    ('owner', 'price.override'), ('owner', 'discount.give'),
    ('admin', 'price.override'), ('admin', 'discount.give')
  ) AS p(role_key, permission) ON p.role_key = r.key
 WHERE r.is_system
ON CONFLICT DO NOTHING;

ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;

ALTER TABLE pos_sales ADD COLUMN request_hash text;
ALTER TABLE payments ADD COLUMN request_hash text;
ALTER TABLE supplier_payments ADD COLUMN request_hash text;
ALTER TABLE goods_receipts ADD COLUMN request_hash text;

CREATE FUNCTION app_norm_ref(ref text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  AS $$ SELECT upper(regexp_replace(ref, '\s', '', 'g')) $$;

ALTER TABLE vendor_bills NO FORCE ROW LEVEL SECURITY;
DO $$
DECLARE
  clashes int;
BEGIN
  SELECT count(*) INTO clashes FROM (
    SELECT 1 FROM vendor_bills GROUP BY org_id, supplier_id, app_norm_ref(supplier_ref) HAVING count(*) > 1
  ) x;
  IF clashes = 0 THEN
    CREATE UNIQUE INDEX vendor_bills_norm_ref_key ON vendor_bills (org_id, supplier_id, app_norm_ref(supplier_ref));
  ELSE
    RAISE NOTICE 'vendor_bills: % supplier invoice numbers already differ only by case or spaces; unique index not created, review them (see docs)', clashes;
    CREATE INDEX vendor_bills_norm_ref_idx ON vendor_bills (org_id, supplier_id, app_norm_ref(supplier_ref));
  END IF;
END $$;
ALTER TABLE vendor_bills FORCE ROW LEVEL SECURITY;
