-- Advanced ERP: cashier (POS), payroll, manufacturing, fixed assets.
-- Every step with money posts a journal entry in the same transaction.

-- -------------------------------------------------------------------- POS --

CREATE TABLE pos_registers (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id    uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  name         text NOT NULL CHECK (length(trim(name)) > 0),
  is_active    boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id)    REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, warehouse_id) REFERENCES warehouses (org_id, id),
  UNIQUE (org_id, name),
  UNIQUE (org_id, id)
);

CREATE TABLE pos_sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  register_id   uuid NOT NULL,
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opening_cash  bigint NOT NULL CHECK (opening_cash >= 0),
  expected_cash bigint,
  counted_cash  bigint CHECK (counted_cash >= 0),
  opened_by     uuid NOT NULL REFERENCES users(id),
  opened_at     timestamptz NOT NULL DEFAULT now(),
  closed_by     uuid REFERENCES users(id),
  closed_at     timestamptz,
  journal_entry_id uuid,
  FOREIGN KEY (org_id, register_id)      REFERENCES pos_registers (org_id, id),
  FOREIGN KEY (org_id, journal_entry_id) REFERENCES journal_entries (org_id, id),
  UNIQUE (org_id, id),
  CHECK (status = 'open' OR (closed_at IS NOT NULL AND counted_cash IS NOT NULL AND expected_cash IS NOT NULL))
);
-- Two open sessions on the same register are impossible.
CREATE UNIQUE INDEX pos_sessions_one_open ON pos_sessions (org_id, register_id) WHERE status = 'open';

CREATE TABLE pos_sales (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id       uuid NOT NULL,
  number           text NOT NULL,
  customer_id      uuid,
  method           text NOT NULL CHECK (method IN ('cash', 'card')),
  subtotal         bigint NOT NULL CHECK (subtotal >= 0),
  discount         bigint NOT NULL DEFAULT 0 CHECK (discount >= 0 AND discount <= subtotal),
  tax              bigint NOT NULL CHECK (tax >= 0),
  total            bigint NOT NULL CHECK (total = subtotal - discount + tax),
  cost             bigint NOT NULL CHECK (cost >= 0),
  idempotency_key  text,
  journal_entry_id uuid,
  created_by       uuid NOT NULL REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, session_id)       REFERENCES pos_sessions (org_id, id),
  FOREIGN KEY (org_id, customer_id)      REFERENCES customers (org_id, id),
  FOREIGN KEY (org_id, journal_entry_id) REFERENCES journal_entries (org_id, id),
  UNIQUE (org_id, number),
  UNIQUE (org_id, idempotency_key),
  UNIQUE (org_id, id)
);

CREATE TABLE pos_sale_lines (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL,
  sale_id    uuid NOT NULL,
  item_id    uuid NOT NULL,
  qty        integer NOT NULL CHECK (qty > 0),
  unit_price bigint NOT NULL CHECK (unit_price >= 0),
  discount   bigint NOT NULL DEFAULT 0 CHECK (discount >= 0),
  tax_bp     integer NOT NULL,
  tax        bigint NOT NULL,
  cost       bigint NOT NULL,
  FOREIGN KEY (org_id, sale_id) REFERENCES pos_sales (org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, item_id) REFERENCES items (org_id, id),
  CHECK (discount <= unit_price * qty)
);

-- ---------------------------------------------------------------- payroll --

CREATE TABLE employees (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id   uuid NOT NULL,
  name        text NOT NULL CHECK (length(trim(name)) > 0),
  job_title   text NOT NULL DEFAULT '',
  base_salary bigint NOT NULL CHECK (base_salary >= 0),
  hired_on    date,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id) REFERENCES branches (org_id, id),
  UNIQUE (org_id, id)
);

CREATE TABLE payroll_runs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  period           text NOT NULL CHECK (period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  status           text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'paid')),
  created_by       uuid NOT NULL REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  approved_by      uuid REFERENCES users(id),
  approved_at      timestamptz,
  journal_entry_id uuid,
  payment_entry_id uuid,
  FOREIGN KEY (org_id, journal_entry_id) REFERENCES journal_entries (org_id, id),
  FOREIGN KEY (org_id, payment_entry_id) REFERENCES journal_entries (org_id, id),
  -- One payroll per month.
  UNIQUE (org_id, period),
  UNIQUE (org_id, id),
  CHECK (status = 'draft' OR approved_by IS NOT NULL)
);

CREATE TABLE payroll_lines (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL,
  run_id      uuid NOT NULL,
  employee_id uuid NOT NULL,
  base_salary bigint NOT NULL CHECK (base_salary >= 0),
  days_worked integer NOT NULL DEFAULT 30 CHECK (days_worked BETWEEN 0 AND 30),
  allowances  bigint NOT NULL DEFAULT 0 CHECK (allowances >= 0),
  deductions  bigint NOT NULL DEFAULT 0 CHECK (deductions >= 0),
  note        text NOT NULL DEFAULT '',
  FOREIGN KEY (org_id, run_id)      REFERENCES payroll_runs (org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, employee_id) REFERENCES employees (org_id, id),
  UNIQUE (org_id, run_id, employee_id)
);

-- ---------------------------------------------------------- manufacturing --

-- A recipe: to make output_qty of item_id, use these components. Versions
-- are never edited once active; a change is a new version.
CREATE TABLE boms (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  item_id    uuid NOT NULL,
  version    integer NOT NULL CHECK (version > 0),
  output_qty integer NOT NULL CHECK (output_qty > 0),
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, item_id) REFERENCES items (org_id, id),
  UNIQUE (org_id, item_id, version),
  UNIQUE (org_id, id)
);

CREATE TABLE bom_lines (
  id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id  uuid NOT NULL,
  bom_id  uuid NOT NULL,
  item_id uuid NOT NULL,
  qty     integer NOT NULL CHECK (qty > 0),
  FOREIGN KEY (org_id, bom_id)  REFERENCES boms (org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, item_id) REFERENCES items (org_id, id)
);

CREATE TABLE manufacturing_orders (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id     uuid NOT NULL,
  number        text NOT NULL,
  bom_id        uuid NOT NULL,
  item_id       uuid NOT NULL,
  warehouse_id  uuid NOT NULL,
  planned_qty   integer NOT NULL CHECK (planned_qty > 0),
  produced_qty  integer CHECK (produced_qty >= 0),
  scrap_qty     integer CHECK (scrap_qty >= 0),
  status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_progress', 'done', 'cancelled')),
  material_cost bigint NOT NULL DEFAULT 0 CHECK (material_cost >= 0),
  start_entry_id    uuid,
  complete_entry_id uuid,
  created_by    uuid NOT NULL REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  started_at    timestamptz,
  completed_at  timestamptz,
  FOREIGN KEY (org_id, branch_id)         REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, bom_id)            REFERENCES boms (org_id, id),
  FOREIGN KEY (org_id, item_id)           REFERENCES items (org_id, id),
  FOREIGN KEY (org_id, warehouse_id)      REFERENCES warehouses (org_id, id),
  FOREIGN KEY (org_id, start_entry_id)    REFERENCES journal_entries (org_id, id),
  FOREIGN KEY (org_id, complete_entry_id) REFERENCES journal_entries (org_id, id),
  UNIQUE (org_id, number),
  UNIQUE (org_id, id),
  CHECK (status <> 'done' OR produced_qty IS NOT NULL)
);

-- The components an order needs, copied from the recipe when it is created,
-- so a later recipe version never changes an order already planned.
CREATE TABLE manufacturing_order_components (
  id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id  uuid NOT NULL,
  mo_id   uuid NOT NULL,
  item_id uuid NOT NULL,
  qty     integer NOT NULL CHECK (qty > 0),
  cost    bigint,
  FOREIGN KEY (org_id, mo_id)   REFERENCES manufacturing_orders (org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, item_id) REFERENCES items (org_id, id)
);

-- ----------------------------------------------------------- fixed assets --

CREATE TABLE fixed_assets (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id    uuid NOT NULL,
  name         text NOT NULL CHECK (length(trim(name)) > 0),
  cost         bigint NOT NULL CHECK (cost > 0),
  salvage      bigint NOT NULL DEFAULT 0 CHECK (salvage >= 0 AND salvage < cost),
  life_months  integer NOT NULL CHECK (life_months > 0),
  start_date   date NOT NULL,
  depreciated  bigint NOT NULL DEFAULT 0 CHECK (depreciated >= 0 AND depreciated <= cost - salvage),
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disposed')),
  disposed_on  date,
  journal_entry_id uuid,
  created_by   uuid NOT NULL REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id)        REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, journal_entry_id) REFERENCES journal_entries (org_id, id),
  UNIQUE (org_id, id)
);

-- One depreciation row per asset per month: running the month twice cannot
-- depreciate twice.
CREATE TABLE depreciation_entries (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  asset_id         uuid NOT NULL,
  period           text NOT NULL CHECK (period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  amount           bigint NOT NULL CHECK (amount > 0),
  journal_entry_id uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, asset_id)         REFERENCES fixed_assets (org_id, id),
  FOREIGN KEY (org_id, journal_entry_id) REFERENCES journal_entries (org_id, id),
  UNIQUE (org_id, asset_id, period),
  UNIQUE (org_id, id)
);

-- New journal sources.
ALTER TABLE journal_entries DROP CONSTRAINT journal_entries_source_type_check;
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_source_type_check CHECK (source_type IN (
  'invoice', 'payment', 'manual', 'goods_receipt', 'vendor_bill', 'supplier_payment', 'delivery', 'stock_adjustment',
  'pos_sale', 'pos_close', 'payroll', 'payroll_payment', 'mo_start', 'mo_complete', 'fixed_asset', 'depreciation'
));

-- -------------------------------------------------------------------- RLS --

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'pos_registers', 'pos_sessions', 'pos_sales', 'pos_sale_lines', 'employees', 'payroll_runs', 'payroll_lines',
    'boms', 'bom_lines', 'manufacturing_orders', 'manufacturing_order_components', 'fixed_assets', 'depreciation_entries'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org())', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  pos_registers, pos_sessions, employees, payroll_runs, payroll_lines, manufacturing_orders,
  manufacturing_order_components, fixed_assets
TO lafta_app;
-- Sales, recipes and depreciation rows are written once.
GRANT SELECT, INSERT ON pos_sales, pos_sale_lines, bom_lines, depreciation_entries TO lafta_app;
GRANT SELECT, INSERT ON boms TO lafta_app;
GRANT UPDATE (status) ON boms TO lafta_app;
GRANT UPDATE (journal_entry_id) ON pos_sales, depreciation_entries TO lafta_app;

-- ------------------------------------------- existing organizations: data --

ALTER TABLE organizations NO FORCE ROW LEVEL SECURITY;
ALTER TABLE accounts NO FORCE ROW LEVEL SECURITY;
ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;

INSERT INTO accounts (org_id, code, name_ar, name_en, type)
SELECT o.id, a.code, a.name_ar, a.name_en, a.type
  FROM organizations o
 CROSS JOIN (VALUES
   ('1302', 'إنتاج تحت التشغيل', 'Work in progress', 'asset'),
   ('1501', 'الأصول الثابتة', 'Fixed assets', 'asset'),
   ('1502', 'مجمع الإهلاك', 'Accumulated depreciation', 'asset'),
   ('2301', 'رواتب مستحقة', 'Salaries payable', 'liability'),
   ('2302', 'استقطاعات رواتب مستحقة', 'Payroll deductions payable', 'liability'),
   ('5104', 'عجز وزيادة الخزينة', 'Cash over and short', 'expense'),
   ('5105', 'هالك التصنيع', 'Manufacturing scrap', 'expense'),
   ('5106', 'مصروف الإهلاك', 'Depreciation expense', 'expense'),
   ('5201', 'الرواتب والأجور', 'Salaries and wages', 'expense')
 ) AS a(code, name_ar, name_en, type)
ON CONFLICT (org_id, code) DO NOTHING;

INSERT INTO role_permissions (org_id, role_id, permission)
SELECT r.org_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES
    ('owner', 'pos.sell'), ('owner', 'pos.manage'), ('owner', 'payroll.manage'), ('owner', 'payroll.approve'),
    ('owner', 'manufacturing.manage'), ('owner', 'assets.manage'),
    ('admin', 'pos.sell'), ('admin', 'pos.manage'), ('admin', 'payroll.manage'),
    ('admin', 'manufacturing.manage'), ('admin', 'assets.manage'),
    ('branch_manager', 'pos.sell'), ('branch_manager', 'pos.manage'), ('branch_manager', 'manufacturing.manage'),
    ('accountant', 'payroll.manage'), ('accountant', 'assets.manage'),
    ('receptionist', 'pos.sell')
  ) AS p(role_key, permission) ON p.role_key = r.key
 WHERE r.is_system
ON CONFLICT DO NOTHING;

ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
ALTER TABLE accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;

-- Stock moves from the cashier and from production.
ALTER TABLE stock_moves DROP CONSTRAINT stock_moves_kind_check;
ALTER TABLE stock_moves ADD CONSTRAINT stock_moves_kind_check
  CHECK (kind IN ('receipt', 'delivery', 'transfer', 'adjustment', 'pos', 'consume', 'produce'));
