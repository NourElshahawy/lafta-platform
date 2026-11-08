-- ERP core: items, warehouses, suppliers, stock (weighted average cost),
-- purchasing (order → receipt → supplier bill → supplier payment) and
-- selling (quote → order → delivery → invoice).
--
-- Every stock change is an append-only row in stock_moves, and stock_levels
-- holds the running quantity and value per item and warehouse, updated in the
-- same transaction. Quantities are whole units; money is piasters.

-- Gap-free document numbers per organization, kind and year (PO-2026-000001).
CREATE TABLE doc_counters (
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kind        text NOT NULL,
  year        integer NOT NULL,
  last_number integer NOT NULL,
  PRIMARY KEY (org_id, kind, year)
);

CREATE TABLE items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  sku           text,
  name          text NOT NULL CHECK (length(trim(name)) > 0),
  unit          text NOT NULL DEFAULT 'قطعة',
  kind          text NOT NULL DEFAULT 'stock' CHECK (kind IN ('stock', 'service')),
  sale_price    bigint NOT NULL DEFAULT 0 CHECK (sale_price >= 0),
  tax_bp        integer NOT NULL DEFAULT 1400 CHECK (tax_bp BETWEEN 0 AND 10000),
  reorder_level integer NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, sku),
  UNIQUE (org_id, id)
);

CREATE TABLE warehouses (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id  uuid NOT NULL,
  name       text NOT NULL CHECK (length(trim(name)) > 0),
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id) REFERENCES branches (org_id, id),
  UNIQUE (org_id, name),
  UNIQUE (org_id, id)
);

CREATE TABLE suppliers (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name       text NOT NULL CHECK (length(trim(name)) > 0),
  phone      text,
  tax_id     text,
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id)
);

CREATE TABLE stock_levels (
  org_id       uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  item_id      uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  qty          integer NOT NULL DEFAULT 0 CHECK (qty >= 0),
  value        bigint  NOT NULL DEFAULT 0 CHECK (value >= 0),
  reserved     integer NOT NULL DEFAULT 0 CHECK (reserved >= 0 AND reserved <= qty),
  PRIMARY KEY (org_id, item_id, warehouse_id),
  FOREIGN KEY (org_id, item_id)      REFERENCES items (org_id, id),
  FOREIGN KEY (org_id, warehouse_id) REFERENCES warehouses (org_id, id),
  CHECK (qty > 0 OR value = 0)
);

CREATE TABLE stock_moves (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  item_id      uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  qty          integer NOT NULL CHECK (qty <> 0),
  value        bigint  NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('receipt', 'delivery', 'transfer', 'adjustment')),
  ref_type     text,
  ref_id       uuid,
  note         text NOT NULL DEFAULT '',
  created_by   uuid NOT NULL REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, item_id)      REFERENCES items (org_id, id),
  FOREIGN KEY (org_id, warehouse_id) REFERENCES warehouses (org_id, id),
  CHECK ((qty > 0) = (value >= 0))
);
CREATE INDEX stock_moves_item_idx ON stock_moves (org_id, item_id, created_at);

-- ------------------------------------------------------------ purchasing --

CREATE TABLE purchase_orders (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id     uuid NOT NULL,
  number        text NOT NULL,
  supplier_id   uuid NOT NULL,
  warehouse_id  uuid NOT NULL,
  status        text NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft', 'approved', 'partially_received', 'received', 'cancelled')),
  expected_date date,
  notes         text NOT NULL DEFAULT '',
  approved_by   uuid REFERENCES users(id),
  approved_at   timestamptz,
  created_by    uuid NOT NULL REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id)    REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, supplier_id)  REFERENCES suppliers (org_id, id),
  FOREIGN KEY (org_id, warehouse_id) REFERENCES warehouses (org_id, id),
  UNIQUE (org_id, number),
  UNIQUE (org_id, id),
  CHECK (status IN ('draft', 'cancelled') OR approved_by IS NOT NULL)
);

CREATE TABLE purchase_order_lines (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL,
  po_id        uuid NOT NULL,
  item_id      uuid NOT NULL,
  qty          integer NOT NULL CHECK (qty > 0),
  unit_cost    bigint  NOT NULL CHECK (unit_cost >= 0),
  tax_bp       integer NOT NULL CHECK (tax_bp BETWEEN 0 AND 10000),
  received_qty integer NOT NULL DEFAULT 0 CHECK (received_qty BETWEEN 0 AND qty),
  billed_qty   integer NOT NULL DEFAULT 0 CHECK (billed_qty BETWEEN 0 AND received_qty),
  FOREIGN KEY (org_id, po_id)   REFERENCES purchase_orders (org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, item_id) REFERENCES items (org_id, id),
  UNIQUE (org_id, id)
);

CREATE TABLE goods_receipts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  po_id            uuid NOT NULL,
  number           text NOT NULL,
  value            bigint NOT NULL CHECK (value >= 0),
  journal_entry_id uuid,
  idempotency_key  text,
  created_by       uuid NOT NULL REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, po_id)            REFERENCES purchase_orders (org_id, id),
  FOREIGN KEY (org_id, journal_entry_id) REFERENCES journal_entries (org_id, id),
  UNIQUE (org_id, number),
  UNIQUE (org_id, idempotency_key),
  UNIQUE (org_id, id)
);

CREATE TABLE goods_receipt_lines (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL,
  receipt_id uuid NOT NULL,
  po_line_id uuid NOT NULL,
  qty        integer NOT NULL CHECK (qty > 0),
  value      bigint NOT NULL CHECK (value >= 0),
  FOREIGN KEY (org_id, receipt_id) REFERENCES goods_receipts (org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, po_line_id) REFERENCES purchase_order_lines (org_id, id)
);

CREATE TABLE vendor_bills (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id        uuid NOT NULL,
  supplier_id      uuid NOT NULL,
  po_id            uuid NOT NULL,
  supplier_ref     text NOT NULL CHECK (length(trim(supplier_ref)) > 0),
  bill_date        date NOT NULL,
  subtotal         bigint NOT NULL CHECK (subtotal >= 0),
  tax              bigint NOT NULL CHECK (tax >= 0),
  total            bigint NOT NULL CHECK (total = subtotal + tax),
  paid             bigint NOT NULL DEFAULT 0 CHECK (paid >= 0 AND paid <= total),
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid')),
  journal_entry_id uuid,
  created_by       uuid NOT NULL REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id)        REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, supplier_id)      REFERENCES suppliers (org_id, id),
  FOREIGN KEY (org_id, po_id)            REFERENCES purchase_orders (org_id, id),
  FOREIGN KEY (org_id, journal_entry_id) REFERENCES journal_entries (org_id, id),
  -- The same supplier invoice cannot be entered twice.
  UNIQUE (org_id, supplier_id, supplier_ref),
  UNIQUE (org_id, id),
  CHECK ((status = 'paid') = (paid = total))
);

CREATE TABLE vendor_bill_lines (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL,
  bill_id    uuid NOT NULL,
  po_line_id uuid NOT NULL,
  qty        integer NOT NULL CHECK (qty > 0),
  unit_cost  bigint NOT NULL CHECK (unit_cost >= 0),
  tax_bp     integer NOT NULL,
  subtotal   bigint NOT NULL,
  tax        bigint NOT NULL,
  FOREIGN KEY (org_id, bill_id)    REFERENCES vendor_bills (org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, po_line_id) REFERENCES purchase_order_lines (org_id, id)
);

CREATE TABLE supplier_payments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id        uuid NOT NULL,
  bill_id          uuid NOT NULL,
  amount           bigint NOT NULL CHECK (amount > 0),
  method           text NOT NULL CHECK (method IN ('cash', 'transfer')),
  paid_at          timestamptz NOT NULL DEFAULT now(),
  idempotency_key  text,
  journal_entry_id uuid,
  created_by       uuid NOT NULL REFERENCES users(id),
  FOREIGN KEY (org_id, branch_id)        REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, bill_id)          REFERENCES vendor_bills (org_id, id),
  FOREIGN KEY (org_id, journal_entry_id) REFERENCES journal_entries (org_id, id),
  UNIQUE (org_id, idempotency_key)
);

-- ----------------------------------------------------------------- sales --

CREATE TABLE sales_orders (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id      uuid NOT NULL,
  number         text NOT NULL,
  customer_id    uuid NOT NULL,
  warehouse_id   uuid NOT NULL,
  opportunity_id uuid,
  status         text NOT NULL DEFAULT 'quote'
                 CHECK (status IN ('quote', 'confirmed', 'delivered', 'invoiced', 'cancelled')),
  valid_until    date,
  notes          text NOT NULL DEFAULT '',
  cost           bigint NOT NULL DEFAULT 0 CHECK (cost >= 0),
  delivery_entry_id uuid,
  created_by     uuid NOT NULL REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id)         REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, customer_id)       REFERENCES customers (org_id, id),
  FOREIGN KEY (org_id, warehouse_id)      REFERENCES warehouses (org_id, id),
  FOREIGN KEY (org_id, opportunity_id)    REFERENCES crm_opportunities (org_id, id),
  FOREIGN KEY (org_id, delivery_entry_id) REFERENCES journal_entries (org_id, id),
  UNIQUE (org_id, number),
  UNIQUE (org_id, id)
);

CREATE TABLE sales_order_lines (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL,
  so_id      uuid NOT NULL,
  item_id    uuid NOT NULL,
  qty        integer NOT NULL CHECK (qty > 0),
  unit_price bigint  NOT NULL CHECK (unit_price >= 0),
  tax_bp     integer NOT NULL CHECK (tax_bp BETWEEN 0 AND 10000),
  FOREIGN KEY (org_id, so_id)   REFERENCES sales_orders (org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, item_id) REFERENCES items (org_id, id)
);

-- An invoice comes from a booking or from a sales order (or neither, later).
ALTER TABLE invoices ADD COLUMN sales_order_id uuid;
ALTER TABLE invoices ADD FOREIGN KEY (org_id, sales_order_id) REFERENCES sales_orders (org_id, id);
ALTER TABLE invoices ADD UNIQUE (org_id, sales_order_id);
ALTER TABLE invoices ADD CHECK (booking_id IS NULL OR sales_order_id IS NULL);

-- New journal sources.
ALTER TABLE journal_entries DROP CONSTRAINT journal_entries_source_type_check;
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_source_type_check CHECK (source_type IN (
  'invoice', 'payment', 'manual', 'goods_receipt', 'vendor_bill', 'supplier_payment', 'delivery', 'stock_adjustment'
));

-- -------------------------------------------------------------------- RLS --

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'doc_counters', 'items', 'warehouses', 'suppliers', 'stock_levels', 'stock_moves',
    'purchase_orders', 'purchase_order_lines', 'goods_receipts', 'goods_receipt_lines',
    'vendor_bills', 'vendor_bill_lines', 'supplier_payments', 'sales_orders', 'sales_order_lines'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org())', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  doc_counters, items, warehouses, suppliers, stock_levels,
  purchase_orders, purchase_order_lines, vendor_bills, supplier_payments, sales_orders, sales_order_lines
TO lafta_app;
-- History rows are written once and never changed.
GRANT SELECT, INSERT ON stock_moves, goods_receipts, goods_receipt_lines, vendor_bill_lines TO lafta_app;
-- A receipt's total and journal entry are filled in once its lines are written.
GRANT UPDATE (value, journal_entry_id) ON goods_receipts TO lafta_app;

-- ------------------------------------------- existing organizations: data --

ALTER TABLE organizations NO FORCE ROW LEVEL SECURITY;
ALTER TABLE accounts NO FORCE ROW LEVEL SECURITY;
ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;
ALTER TABLE warehouses NO FORCE ROW LEVEL SECURITY;
ALTER TABLE branches NO FORCE ROW LEVEL SECURITY;

INSERT INTO accounts (org_id, code, name_ar, name_en, type)
SELECT o.id, a.code, a.name_ar, a.name_en, a.type
  FROM organizations o
 CROSS JOIN (VALUES
   ('1301', 'المخزون', 'Inventory', 'asset'),
   ('1401', 'ضريبة القيمة المضافة على المشتريات', 'VAT receivable', 'asset'),
   ('2101', 'الموردين', 'Accounts payable', 'liability'),
   ('2102', 'بضاعة مستلمة لم تصل فاتورتها', 'Goods received not billed', 'liability'),
   ('4102', 'إيرادات المبيعات', 'Sales revenue', 'revenue'),
   ('5102', 'تكلفة البضاعة المباعة', 'Cost of goods sold', 'expense'),
   ('5103', 'فروقات الجرد', 'Stock count differences', 'expense')
 ) AS a(code, name_ar, name_en, type)
ON CONFLICT (org_id, code) DO NOTHING;

-- One warehouse for each organization's first branch.
INSERT INTO warehouses (org_id, branch_id, name)
SELECT DISTINCT ON (b.org_id) b.org_id, b.id, 'المخزن الرئيسي'
  FROM branches b
 ORDER BY b.org_id, b.created_at
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (org_id, role_id, permission)
SELECT r.org_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES
    ('owner', 'inventory.view'), ('owner', 'inventory.manage'), ('owner', 'purchase.manage'),
    ('owner', 'purchase.approve'), ('owner', 'sales.manage'), ('owner', 'reports.view'),
    ('admin', 'inventory.view'), ('admin', 'inventory.manage'), ('admin', 'purchase.manage'),
    ('admin', 'purchase.approve'), ('admin', 'sales.manage'), ('admin', 'reports.view'),
    ('branch_manager', 'inventory.view'), ('branch_manager', 'inventory.manage'),
    ('branch_manager', 'purchase.manage'), ('branch_manager', 'sales.manage'),
    ('accountant', 'inventory.view'), ('accountant', 'purchase.manage'), ('accountant', 'reports.view')
  ) AS p(role_key, permission) ON p.role_key = r.key
 WHERE r.is_system
ON CONFLICT DO NOTHING;

ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
ALTER TABLE accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
ALTER TABLE warehouses FORCE ROW LEVEL SECURITY;
ALTER TABLE branches FORCE ROW LEVEL SECURITY;
