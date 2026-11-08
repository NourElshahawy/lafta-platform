-- Online store tied to stock.
-- A visitor (no account) browses the published products of a published store
-- and places an order: the stock is reserved at once, so two visitors cannot
-- buy the last piece. Staff then confirm (a sales order is made from it),
-- ship (stock leaves at average cost, cost of sales is posted) and mark it
-- delivered (the invoice is issued and the payment recorded).

CREATE TABLE stores (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                 uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name                   text NOT NULL CHECK (length(trim(name)) > 0),
  slug                   text NOT NULL CHECK (slug ~ '^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$'),
  tagline                text NOT NULL DEFAULT '',
  warehouse_id           uuid NOT NULL,
  delivery_item_id       uuid NOT NULL,
  delivery_fee           bigint NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  free_delivery_over     bigint CHECK (free_delivery_over > 0),
  cod_enabled            boolean NOT NULL DEFAULT true,
  transfer_enabled       boolean NOT NULL DEFAULT false,
  transfer_instructions  text NOT NULL DEFAULT '',
  is_published           boolean NOT NULL DEFAULT false,
  created_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, warehouse_id) REFERENCES warehouses (org_id, id),
  FOREIGN KEY (org_id, delivery_item_id) REFERENCES items (org_id, id),
  CHECK (cod_enabled OR transfer_enabled)
);

-- The only table a visitor reads before an organization is known: which
-- organization a store address belongs to. Anyone may read it; only the
-- organization itself may write its own row.
CREATE TABLE store_directory (
  slug         text PRIMARY KEY,
  org_id       uuid NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
  is_published boolean NOT NULL DEFAULT false
);

CREATE TABLE store_products (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  item_id     uuid NOT NULL,
  description text NOT NULL DEFAULT '',
  image_url   text CHECK (image_url ~ '^https://'),
  position    integer NOT NULL DEFAULT 0,
  is_published boolean NOT NULL DEFAULT true,
  UNIQUE (org_id, item_id),
  FOREIGN KEY (org_id, item_id) REFERENCES items (org_id, id)
);

CREATE TABLE store_orders (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  store_id        uuid NOT NULL,
  number          text NOT NULL,
  public_token    text NOT NULL UNIQUE CHECK (length(public_token) >= 32),
  customer_id     uuid NOT NULL,
  customer_name   text NOT NULL CHECK (length(trim(customer_name)) > 0),
  phone           text NOT NULL CHECK (length(phone) BETWEEN 8 AND 20),
  address         text NOT NULL CHECK (length(trim(address)) > 0),
  city            text NOT NULL DEFAULT '',
  notes           text NOT NULL DEFAULT '',
  payment_method  text NOT NULL CHECK (payment_method IN ('cod', 'transfer')),
  status          text NOT NULL DEFAULT 'placed' CHECK (status IN ('placed', 'confirmed', 'shipped', 'delivered', 'cancelled')),
  subtotal        bigint NOT NULL CHECK (subtotal >= 0),
  tax             bigint NOT NULL CHECK (tax >= 0),
  delivery_fee    bigint NOT NULL CHECK (delivery_fee >= 0),
  total           bigint NOT NULL CHECK (total = subtotal + tax + delivery_fee),
  sales_order_id  uuid,
  invoice_id      uuid,
  cancel_reason   text,
  idempotency_key text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  confirmed_at    timestamptz,
  shipped_at      timestamptz,
  delivered_at    timestamptz,
  UNIQUE (org_id, number),
  UNIQUE (org_id, idempotency_key),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, store_id) REFERENCES stores (org_id, id),
  FOREIGN KEY (org_id, customer_id) REFERENCES customers (org_id, id),
  FOREIGN KEY (org_id, sales_order_id) REFERENCES sales_orders (org_id, id),
  FOREIGN KEY (org_id, invoice_id) REFERENCES invoices (org_id, id),
  CHECK (status = 'placed' OR status = 'cancelled' OR sales_order_id IS NOT NULL),
  CHECK (status <> 'delivered' OR invoice_id IS NOT NULL),
  CHECK (status <> 'cancelled' OR length(trim(coalesce(cancel_reason, ''))) > 0)
);
CREATE INDEX store_orders_status ON store_orders (org_id, status, created_at);

CREATE TABLE store_order_lines (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  order_id   uuid NOT NULL,
  item_id    uuid NOT NULL,
  name       text NOT NULL,
  qty        integer NOT NULL CHECK (qty > 0),
  unit_price bigint NOT NULL CHECK (unit_price >= 0),
  tax_bp     integer NOT NULL CHECK (tax_bp BETWEEN 0 AND 10000),
  subtotal   bigint NOT NULL CHECK (subtotal = unit_price * qty),
  tax        bigint NOT NULL CHECK (tax >= 0),
  FOREIGN KEY (org_id, order_id) REFERENCES store_orders (org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, item_id) REFERENCES items (org_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['stores', 'store_products', 'store_orders', 'store_order_lines'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org())', t);
  END LOOP;
END $$;

ALTER TABLE store_directory ENABLE ROW LEVEL SECURITY;
ALTER TABLE store_directory FORCE ROW LEVEL SECURITY;
CREATE POLICY directory_read ON store_directory FOR SELECT USING (true);
CREATE POLICY directory_insert ON store_directory FOR INSERT WITH CHECK (org_id = app_current_org());
CREATE POLICY directory_update ON store_directory FOR UPDATE USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());

GRANT SELECT, INSERT, UPDATE ON stores, store_directory, store_products TO lafta_app;
GRANT SELECT, INSERT, UPDATE ON store_orders TO lafta_app;   -- orders are cancelled, never deleted
GRANT SELECT, INSERT ON store_order_lines TO lafta_app;

ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;
INSERT INTO role_permissions (org_id, role_id, permission)
SELECT r.org_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES
    ('owner', 'store.view'), ('owner', 'store.manage'),
    ('admin', 'store.view'), ('admin', 'store.manage'),
    ('branch_manager', 'store.view'), ('branch_manager', 'store.manage'),
    ('accountant', 'store.view')
  ) AS p(role_key, permission) ON p.role_key = r.key
 WHERE r.is_system
ON CONFLICT DO NOTHING;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
