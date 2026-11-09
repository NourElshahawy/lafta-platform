-- Returns: from a cashier sale, from an invoiced sales order, and to a
-- supplier. Each return is linked to its original document and goes through
-- draft → pending_review → approved → posted (or rejected / cancelled).
--
-- Approving a return is separate from posting it to the books, and both are
-- separate from paying the refund. Posting is OFF for every company until
-- the return policy is approved (posting_enabled in return_settings): the
-- return window, the refund method, the cost of returned goods and the tax
-- treatment are open decisions. Until then returns can be drafted, reviewed
-- and approved, but nothing reaches stock or the books.
--
-- Posted journal entries are never edited: a posted return writes its own
-- new entries that reverse the sale or purchase.

CREATE TABLE return_settings (
  org_id          uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  posting_enabled boolean NOT NULL DEFAULT false,
  -- NULL = no limit set (the window is an open decision).
  window_days     integer CHECK (window_days > 0),
  -- The person who approved a return may not also pay its refund.
  refund_needs_second_person boolean NOT NULL DEFAULT true,
  updated_by      uuid REFERENCES users(id),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE return_documents (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id        uuid NOT NULL,
  warehouse_id     uuid NOT NULL,
  number           text NOT NULL,
  kind             text NOT NULL CHECK (kind IN ('pos_sale', 'sales_order', 'supplier')),
  pos_sale_id      uuid,
  sales_order_id   uuid,
  invoice_id       uuid,
  po_id            uuid,
  customer_id      uuid,
  supplier_id      uuid,
  status           text NOT NULL DEFAULT 'draft'
                   CHECK (status IN ('draft', 'pending_review', 'approved', 'posted', 'rejected', 'cancelled')),
  reason           text NOT NULL CHECK (length(trim(reason)) > 0),
  review_note      text,
  -- Refund value (customer returns) or amount the supplier owes back. Set again when posted.
  subtotal         bigint NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax              bigint NOT NULL DEFAULT 0 CHECK (tax >= 0),
  total            bigint NOT NULL DEFAULT 0 CHECK (total = subtotal + tax),
  -- Stock value that came back in (customer) or went out (supplier), when posted.
  cost             bigint NOT NULL DEFAULT 0 CHECK (cost >= 0),
  refunded         bigint NOT NULL DEFAULT 0 CHECK (refunded >= 0 AND refunded <= total),
  -- Credit note (customer) or debit note (supplier) number and its printed copy, from posting.
  note_number      text,
  snapshot         jsonb,
  journal_entry_id uuid,
  idempotency_key  text,
  request_hash     text,
  created_by       uuid NOT NULL REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  submitted_at     timestamptz,
  approved_by      uuid REFERENCES users(id),
  approved_at      timestamptz,
  posted_by        uuid REFERENCES users(id),
  posted_at        timestamptz,
  FOREIGN KEY (org_id, branch_id)        REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, warehouse_id)     REFERENCES warehouses (org_id, id),
  FOREIGN KEY (org_id, pos_sale_id)      REFERENCES pos_sales (org_id, id),
  FOREIGN KEY (org_id, sales_order_id)   REFERENCES sales_orders (org_id, id),
  FOREIGN KEY (org_id, invoice_id)       REFERENCES invoices (org_id, id),
  FOREIGN KEY (org_id, po_id)            REFERENCES purchase_orders (org_id, id),
  FOREIGN KEY (org_id, customer_id)      REFERENCES customers (org_id, id),
  FOREIGN KEY (org_id, supplier_id)      REFERENCES suppliers (org_id, id),
  FOREIGN KEY (org_id, journal_entry_id) REFERENCES journal_entries (org_id, id),
  UNIQUE (org_id, number),
  UNIQUE (org_id, note_number),
  UNIQUE (org_id, idempotency_key),
  UNIQUE (org_id, id),
  -- Each kind is linked to its own original document.
  CHECK ((kind = 'pos_sale') = (pos_sale_id IS NOT NULL)),
  CHECK ((kind = 'sales_order') = (sales_order_id IS NOT NULL AND invoice_id IS NOT NULL)),
  CHECK ((kind = 'supplier') = (po_id IS NOT NULL AND supplier_id IS NOT NULL)),
  CHECK ((status = 'posted') = (posted_at IS NOT NULL)),
  CHECK (status <> 'posted' OR note_number IS NOT NULL),
  CHECK (refunded = 0 OR status = 'posted')
);
CREATE INDEX return_documents_pos_idx ON return_documents (org_id, pos_sale_id);
CREATE INDEX return_documents_so_idx ON return_documents (org_id, sales_order_id);
CREATE INDEX return_documents_po_idx ON return_documents (org_id, po_id);

CREATE TABLE return_lines (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL,
  return_id      uuid NOT NULL,
  -- The original line: pos_sale_lines, sales_order_lines or purchase_order_lines.
  source_line_id uuid NOT NULL,
  item_id        uuid NOT NULL,
  qty            numeric(14,3) NOT NULL CHECK (qty > 0),
  unit_price     bigint NOT NULL CHECK (unit_price >= 0),
  tax_bp         integer NOT NULL CHECK (tax_bp BETWEEN 0 AND 10000),
  subtotal       bigint NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax            bigint NOT NULL DEFAULT 0 CHECK (tax >= 0),
  -- Customer returns: the state of the returned item. Supplier returns: NULL.
  condition      text CHECK (condition IN ('sellable', 'inspect', 'damaged')),
  cost           bigint NOT NULL DEFAULT 0 CHECK (cost >= 0),
  FOREIGN KEY (org_id, return_id) REFERENCES return_documents (org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, item_id)   REFERENCES items (org_id, id)
);
CREATE INDEX return_lines_source_idx ON return_lines (org_id, source_line_id);

CREATE TABLE refunds (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  return_id        uuid NOT NULL,
  amount           bigint NOT NULL CHECK (amount > 0),
  method           text NOT NULL CHECK (method IN ('cash', 'card', 'transfer')),
  -- A cash refund paid from a cashier drawer during an open session.
  pos_session_id   uuid,
  journal_entry_id uuid,
  idempotency_key  text,
  request_hash     text,
  paid_by          uuid NOT NULL REFERENCES users(id),
  paid_at          timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, return_id)        REFERENCES return_documents (org_id, id),
  FOREIGN KEY (org_id, pos_session_id)   REFERENCES pos_sessions (org_id, id),
  FOREIGN KEY (org_id, journal_entry_id) REFERENCES journal_entries (org_id, id),
  UNIQUE (org_id, idempotency_key)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['return_settings', 'return_documents', 'return_lines', 'refunds'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org())', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON return_settings, return_documents TO lafta_app;
GRANT SELECT, INSERT, UPDATE ON return_lines TO lafta_app;
-- A refund is written once.
GRANT SELECT, INSERT ON refunds TO lafta_app;
GRANT UPDATE (journal_entry_id) ON refunds TO lafta_app;

-- A posted return's credit or debit note never changes, and a posted return
-- never goes back to another state.
CREATE FUNCTION app_return_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'posted' AND (NEW.status <> 'posted' OR NEW.snapshot IS DISTINCT FROM OLD.snapshot
      OR NEW.total <> OLD.total OR NEW.cost <> OLD.cost OR NEW.note_number IS DISTINCT FROM OLD.note_number) THEN
    RAISE EXCEPTION 'a posted return cannot be changed' USING ERRCODE = '23514';
  END IF;
  IF OLD.status IN ('rejected', 'cancelled') AND NEW.status <> OLD.status THEN
    RAISE EXCEPTION 'a closed return cannot be reopened' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER return_documents_guard BEFORE UPDATE ON return_documents
  FOR EACH ROW EXECUTE FUNCTION app_return_guard();

CREATE FUNCTION app_return_line_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text;
BEGIN
  SELECT status INTO st FROM return_documents WHERE id = OLD.return_id;
  IF st = 'posted' THEN
    RAISE EXCEPTION 'lines of a posted return cannot be changed' USING ERRCODE = '23514';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER return_lines_guard BEFORE UPDATE OR DELETE ON return_lines
  FOR EACH ROW EXECUTE FUNCTION app_return_line_guard();

-- New journal sources and stock moves.
ALTER TABLE journal_entries DROP CONSTRAINT journal_entries_source_type_check;
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_source_type_check CHECK (source_type IN (
  'invoice', 'payment', 'manual', 'goods_receipt', 'vendor_bill', 'supplier_payment', 'delivery', 'stock_adjustment',
  'pos_sale', 'pos_close', 'payroll', 'payroll_payment', 'mo_start', 'mo_complete', 'fixed_asset', 'depreciation',
  'maintenance_part', 'expense', 'return', 'refund'
));
ALTER TABLE stock_moves DROP CONSTRAINT stock_moves_kind_check;
ALTER TABLE stock_moves ADD CONSTRAINT stock_moves_kind_check
  CHECK (kind IN ('receipt', 'delivery', 'transfer', 'adjustment', 'pos', 'consume', 'produce', 'maintenance', 'return'));

-- Accounts and permissions for companies that already exist (new ones get them from the app).
ALTER TABLE accounts NO FORCE ROW LEVEL SECURITY;
ALTER TABLE organizations NO FORCE ROW LEVEL SECURITY;
ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;

INSERT INTO accounts (org_id, code, name_ar, name_en, type)
SELECT o.id, a.code, a.name_ar, a.name_en, a.type
  FROM organizations o
 CROSS JOIN (VALUES
   ('2103', 'مستحق للعملاء عن مرتجعات', 'Customer refunds payable', 'liability'),
   ('4103', 'مردودات المبيعات', 'Sales returns', 'revenue'),
   ('5110', 'تالف المرتجعات', 'Damaged returns', 'expense'),
   ('5111', 'فروق أسعار مرتجعات الموردين', 'Purchase return price differences', 'expense')
 ) AS a(code, name_ar, name_en, type)
ON CONFLICT (org_id, code) DO NOTHING;

INSERT INTO role_permissions (org_id, role_id, permission)
SELECT r.org_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES
    ('owner', 'return.approve'), ('owner', 'return.refund'),
    ('admin', 'return.approve'), ('admin', 'return.refund')
  ) AS p(role_key, permission) ON p.role_key = r.key
 WHERE r.is_system
ON CONFLICT DO NOTHING;

ALTER TABLE accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
