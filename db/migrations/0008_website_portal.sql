-- Website builder and customer portal.
--
-- Website: one site per organization with pages made of sections. Editing
-- changes the draft only; publishing copies the draft to what visitors see
-- and keeps an append-only copy of every published version, so any earlier
-- version can be brought back. A contact form on the site creates a CRM lead.
--
-- Customer portal: staff create a private link for a customer. Only a hash of
-- the link's secret is stored. With the link, the customer sees their own
-- bookings, invoices, online orders and support tickets, and can open a ticket.

CREATE TABLE sites (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name            text NOT NULL CHECK (length(trim(name)) > 0),
  slug            text NOT NULL CHECK (slug ~ '^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$'),
  accent          text NOT NULL DEFAULT 'lime' CHECK (accent IN ('lime', 'teal', 'blue', 'rose', 'amber')),
  phone           text NOT NULL DEFAULT '',
  whatsapp        text NOT NULL DEFAULT '' CHECK (whatsapp ~ '^(\+?\d{8,15})?$'),
  address         text NOT NULL DEFAULT '',
  hours           text NOT NULL DEFAULT '',
  seo_description text NOT NULL DEFAULT '' CHECK (length(seo_description) <= 300),
  is_published    boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id),
  UNIQUE (org_id, id)
);

CREATE TABLE site_directory (
  slug         text PRIMARY KEY,
  org_id       uuid NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
  is_published boolean NOT NULL DEFAULT false
);

CREATE TABLE site_pages (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id            uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  site_id           uuid NOT NULL,
  path              text NOT NULL CHECK (path = '' OR path ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  title             text NOT NULL CHECK (length(trim(title)) > 0),
  draft             jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(draft) = 'array'),
  published         jsonb CHECK (published IS NULL OR jsonb_typeof(published) = 'array'),
  published_title   text,
  published_version integer NOT NULL DEFAULT 0,
  published_at      timestamptz,
  show_in_nav       boolean NOT NULL DEFAULT true,
  position          integer NOT NULL DEFAULT 0,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, path),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, site_id) REFERENCES sites (org_id, id)
);

CREATE TABLE site_page_versions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  page_id      uuid NOT NULL,
  version      integer NOT NULL CHECK (version > 0),
  title        text NOT NULL,
  sections     jsonb NOT NULL,
  published_by uuid REFERENCES users(id),
  published_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, page_id, version),
  FOREIGN KEY (org_id, page_id) REFERENCES site_pages (org_id, id) ON DELETE CASCADE
);

CREATE TABLE portal_links (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  customer_id  uuid NOT NULL,
  token_hash   text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz,
  last_used_at timestamptz,
  created_by   uuid NOT NULL REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, customer_id) REFERENCES customers (org_id, id)
);

-- Lets a portal visitor's link find its organization. Holds no customer data.
CREATE TABLE portal_directory (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sites', 'site_pages', 'site_page_versions', 'portal_links'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org())', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['site_directory', 'portal_directory'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY directory_read ON %I FOR SELECT USING (true)', t);
    EXECUTE format('CREATE POLICY directory_insert ON %I FOR INSERT WITH CHECK (org_id = app_current_org())', t);
    EXECUTE format('CREATE POLICY directory_update ON %I FOR UPDATE USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org())', t);
    EXECUTE format('CREATE POLICY directory_delete ON %I FOR DELETE USING (org_id = app_current_org())', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON sites, site_directory TO lafta_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON site_pages TO lafta_app;
GRANT SELECT, INSERT ON site_page_versions TO lafta_app;           -- history is never rewritten
GRANT SELECT, INSERT ON portal_links TO lafta_app;
GRANT UPDATE (revoked_at, last_used_at) ON portal_links TO lafta_app;
GRANT SELECT, INSERT, DELETE ON portal_directory TO lafta_app;

-- Website visitors and portal customers are not users: a lead from the
-- contact form and a ticket from the portal have no author.
ALTER TABLE crm_leads ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE crm_leads ADD CONSTRAINT crm_leads_author CHECK (created_by IS NOT NULL OR source = 'website');
ALTER TABLE crm_tickets ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE crm_tickets ADD CONSTRAINT crm_tickets_author CHECK (created_by IS NOT NULL OR channel = 'website');

ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;
INSERT INTO role_permissions (org_id, role_id, permission)
SELECT r.org_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES
    ('owner', 'site.view'), ('owner', 'site.manage'),
    ('admin', 'site.view'), ('admin', 'site.manage'),
    ('branch_manager', 'site.view')
  ) AS p(role_key, permission) ON p.role_key = r.key
 WHERE r.is_system
ON CONFLICT DO NOTHING;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
