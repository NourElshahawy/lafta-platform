-- Marketplace, expenses read from documents, and analytics notes.
--
-- Marketplace: a business can list itself in the public LAFTA directory.
-- Visitors search by category, city and name, and can send an inquiry that
-- becomes a CRM lead. A listing that is not listed is visible only inside its
-- own organization.
--
-- Expenses: a cost paid in cash or from the bank (rent, electricity, a small
-- supplier receipt), posted to an expense account with its VAT. It can come
-- from a scanned invoice or receipt that AI read and a person checked.
--
-- AI documents: the uploaded file, what AI read from it, and what happened
-- to it. Nothing is posted until a person reviews and approves the fields.
--
-- Analytics notes: short written summaries of the numbers, kept as history.

CREATE TABLE marketplace_listings (
  org_id      uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  slug        text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$'),
  name        text NOT NULL CHECK (length(trim(name)) > 0 AND length(name) <= 120),
  category    text NOT NULL CHECK (category IN (
                'clinic', 'dental', 'beauty', 'fitness', 'food', 'retail', 'education', 'home_services', 'auto', 'other')),
  city        text NOT NULL CHECK (length(trim(city)) > 0 AND length(city) <= 60),
  area        text NOT NULL DEFAULT '' CHECK (length(area) <= 80),
  tagline     text NOT NULL DEFAULT '' CHECK (length(tagline) <= 140),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 1500),
  phone       text NOT NULL DEFAULT '' CHECK (phone ~ '^(\+?\d{6,15})?$'),
  whatsapp    text NOT NULL DEFAULT '' CHECK (whatsapp ~ '^(\+?\d{8,15})?$'),
  is_listed   boolean NOT NULL DEFAULT false,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX marketplace_listings_search_idx ON marketplace_listings (category, city) WHERE is_listed;

ALTER TABLE marketplace_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketplace_listings FORCE ROW LEVEL SECURITY;
-- Anyone sees listed businesses; an organization also sees its own draft.
CREATE POLICY listing_read ON marketplace_listings FOR SELECT USING (is_listed OR org_id = app_current_org());
CREATE POLICY listing_insert ON marketplace_listings FOR INSERT WITH CHECK (org_id = app_current_org());
CREATE POLICY listing_update ON marketplace_listings FOR UPDATE USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());
GRANT SELECT, INSERT, UPDATE ON marketplace_listings TO lafta_app;

-- Marketplace inquiries are leads without an author, like the website form.
ALTER TABLE crm_leads DROP CONSTRAINT crm_leads_source_check;
ALTER TABLE crm_leads ADD CONSTRAINT crm_leads_source_check
  CHECK (source IN ('walk_in', 'phone', 'whatsapp', 'website', 'marketplace', 'social', 'referral', 'other'));
ALTER TABLE crm_leads DROP CONSTRAINT crm_leads_author;
ALTER TABLE crm_leads ADD CONSTRAINT crm_leads_author CHECK (created_by IS NOT NULL OR source IN ('website', 'marketplace'));

CREATE TABLE expenses (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id        uuid NOT NULL,
  expense_date     date NOT NULL,
  supplier_name    text NOT NULL CHECK (length(trim(supplier_name)) > 0),
  supplier_ref     text NOT NULL DEFAULT '',
  account_id       uuid NOT NULL,
  description      text NOT NULL DEFAULT '',
  subtotal         bigint NOT NULL CHECK (subtotal > 0),
  tax              bigint NOT NULL DEFAULT 0 CHECK (tax >= 0),
  total            bigint NOT NULL,
  paid_from        text NOT NULL CHECK (paid_from IN ('cash', 'bank')),
  journal_entry_id uuid,
  created_by       uuid NOT NULL REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  CHECK (total = subtotal + tax),
  FOREIGN KEY (org_id, branch_id) REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, account_id) REFERENCES accounts (org_id, id),
  FOREIGN KEY (org_id, journal_entry_id) REFERENCES journal_entries (org_id, id)
);
-- The same supplier receipt number is entered once.
CREATE UNIQUE INDEX expenses_supplier_ref_key ON expenses (org_id, lower(trim(supplier_name)), supplier_ref) WHERE supplier_ref <> '';
CREATE INDEX expenses_org_date_idx ON expenses (org_id, expense_date);

CREATE TABLE ai_documents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id    uuid NOT NULL,
  file_name    text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 200),
  media_type   text NOT NULL CHECK (media_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  content      bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 5242880),
  status       text NOT NULL DEFAULT 'uploaded' CHECK (status IN ('uploaded', 'read', 'failed', 'posted', 'discarded')),
  extracted    jsonb,
  error        text,
  model        text,
  read_at      timestamptz,
  expense_id   uuid,
  reviewed_by  uuid REFERENCES users(id),
  reviewed_at  timestamptz,
  created_by   uuid NOT NULL REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  CHECK (status <> 'read' OR extracted IS NOT NULL),
  CHECK (status <> 'posted' OR expense_id IS NOT NULL),
  FOREIGN KEY (org_id, branch_id) REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, expense_id) REFERENCES expenses (org_id, id)
);
CREATE INDEX ai_documents_org_status_idx ON ai_documents (org_id, status);

CREATE TABLE analytics_notes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  period_from date NOT NULL,
  period_to   date NOT NULL CHECK (period_to >= period_from),
  body        text NOT NULL CHECK (length(trim(body)) > 0 AND length(body) <= 6000),
  model       text NOT NULL,
  created_by  uuid NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['expenses', 'ai_documents', 'analytics_notes'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org())', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT ON expenses TO lafta_app;
GRANT UPDATE (journal_entry_id) ON expenses TO lafta_app;
GRANT SELECT, INSERT ON ai_documents TO lafta_app;
-- The file itself is never changed after upload.
GRANT UPDATE (status, extracted, error, model, read_at, expense_id, reviewed_by, reviewed_at) ON ai_documents TO lafta_app;
GRANT SELECT, INSERT ON analytics_notes TO lafta_app;                 -- notes are history

ALTER TABLE journal_entries DROP CONSTRAINT journal_entries_source_type_check;
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_source_type_check CHECK (source_type IN (
  'invoice', 'payment', 'manual', 'goods_receipt', 'vendor_bill', 'supplier_payment', 'delivery', 'stock_adjustment',
  'pos_sale', 'pos_close', 'payroll', 'payroll_payment', 'mo_start', 'mo_complete', 'fixed_asset', 'depreciation',
  'maintenance_part', 'expense'
));

-- Utilities and rent get their own accounts in every chart (new companies get them from the app).
ALTER TABLE accounts NO FORCE ROW LEVEL SECURITY;
ALTER TABLE organizations NO FORCE ROW LEVEL SECURITY;
INSERT INTO accounts (org_id, code, name_ar, name_en, type)
SELECT o.id, a.code, a.name_ar, a.name_en, 'expense'
  FROM organizations o
  CROSS JOIN (VALUES ('5108', 'الإيجار', 'Rent'), ('5109', 'الكهرباء والمياه والإنترنت', 'Utilities')) AS a(code, name_ar, name_en)
ON CONFLICT DO NOTHING;
ALTER TABLE accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;

ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;
INSERT INTO role_permissions (org_id, role_id, permission)
SELECT r.org_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES
    ('owner', 'market.manage'), ('admin', 'market.manage'),
    ('owner', 'expense.record'), ('admin', 'expense.record'), ('branch_manager', 'expense.record'), ('accountant', 'expense.record')
  ) AS p(role_key, permission) ON p.role_key = r.key
 WHERE r.is_system
ON CONFLICT DO NOTHING;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
