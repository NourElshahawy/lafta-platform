-- Which branches each digital product serves (decisions D-ORG-006 to D-ORG-010).
--
-- A product belongs to the company and may work with no branch, one, or many.
-- Linking a branch to a product is an explicit step (never automatic when a
-- branch is created), and the link alone does not show the branch to
-- customers: 'active' is a separate step that needs the product's essential
-- readiness checks to pass. If an active branch later loses an essential
-- check, only the affected new customer actions stop; nothing existing is
-- cancelled or moved.
CREATE TABLE product_branches (
  org_id       uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  product      text NOT NULL CHECK (product IN ('booking', 'store', 'website', 'marketplace')),
  branch_id    uuid NOT NULL,
  status       text NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned', 'active')),
  assigned_by  uuid REFERENCES users(id),
  assigned_at  timestamptz NOT NULL DEFAULT now(),
  activated_by uuid REFERENCES users(id),
  activated_at timestamptz,
  PRIMARY KEY (org_id, product, branch_id),
  CHECK (status <> 'active' OR activated_at IS NOT NULL),
  FOREIGN KEY (org_id, branch_id) REFERENCES branches (org_id, id)
);
ALTER TABLE product_branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_branches FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON product_branches USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());
GRANT SELECT, INSERT, DELETE ON product_branches TO lafta_app;
GRANT UPDATE (status, activated_by, activated_at) ON product_branches TO lafta_app;

-- Companies that already exist keep working as before: their active branches
-- are linked to and active in every product.
ALTER TABLE branches NO FORCE ROW LEVEL SECURITY;
ALTER TABLE product_branches NO FORCE ROW LEVEL SECURITY;
INSERT INTO product_branches (org_id, product, branch_id, status, activated_at)
SELECT b.org_id, p.product, b.id, 'active', now()
  FROM branches b CROSS JOIN (VALUES ('booking'), ('store'), ('website'), ('marketplace')) AS p(product)
 WHERE b.is_active;
ALTER TABLE branches FORCE ROW LEVEL SECURITY;
ALTER TABLE product_branches FORCE ROW LEVEL SECURITY;
