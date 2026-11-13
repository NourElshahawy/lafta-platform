-- 0024 Which LAFTA products a company uses (D-UX-001: one company dashboard and
-- a separate workspace per product). A product with no row is ON, so every
-- existing company keeps everything it had. Switching a product off hides its
-- workspace and removes its permissions from every member until it is switched
-- back on; its data stays untouched. Public pages (store, website, directory)
-- also stop for a product that is off, so the table is readable like the other
-- directories (it holds only product names and on/off). Who may switch
-- products, and whether plans decide it, are open questions (interim: org.manage).
CREATE TABLE product_directory (
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  product    text NOT NULL CHECK (product IN ('booking', 'crm', 'erp', 'operations', 'store', 'website', 'marketplace')),
  enabled    boolean NOT NULL,
  changed_by uuid REFERENCES users(id),
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, product)
);

ALTER TABLE product_directory ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_directory FORCE ROW LEVEL SECURITY;
CREATE POLICY directory_read ON product_directory FOR SELECT USING (true);
CREATE POLICY directory_insert ON product_directory FOR INSERT WITH CHECK (org_id = app_current_org());
CREATE POLICY directory_update ON product_directory FOR UPDATE USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());

GRANT SELECT, INSERT, UPDATE ON product_directory TO lafta_app;

CREATE FUNCTION app_product_enabled(p_org uuid, p_product text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT enabled FROM product_directory WHERE org_id = p_org AND product = p_product), true)
$$;
