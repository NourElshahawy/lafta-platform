-- 0001 Foundation: organizations, users, branches, memberships, roles, audit log.
--
-- Tenant isolation rule: every table that belongs to an organization has an
-- org_id column, ENABLE + FORCE ROW LEVEL SECURITY, and a policy that only
-- lets rows through when org_id = app_current_org(). The app connects as
-- lafta_app, which does not own the tables and cannot bypass RLS.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- The organization and user for the current transaction. The app sets them
-- with SET LOCAL, so they disappear when the transaction ends.
CREATE FUNCTION app_current_org() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.org_id', true), '')::uuid
$$;

CREATE FUNCTION app_current_user() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;

-- ---------------------------------------------------------------- people --

-- A person. Not tied to one organization: the same person can belong to
-- several organizations with a different role in each.
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  name          text NOT NULL,
  phone         text,
  password_hash text,               -- null until an invited user sets one
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_lower CHECK (email = lower(email))
);
CREATE UNIQUE INDEX users_email_key ON users (email);

CREATE TABLE sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,  -- sha256 of the cookie token; the token itself is never stored
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

-- --------------------------------------------------------- organizations --

CREATE TABLE organizations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name           text NOT NULL,
  business_type  text NOT NULL CHECK (business_type IN ('clinic', 'salon', 'other')),
  currency       char(3) NOT NULL DEFAULT 'EGP',
  timezone       text NOT NULL DEFAULT 'Africa/Cairo',
  locale         text NOT NULL DEFAULT 'ar' CHECK (locale IN ('ar', 'en')),
  default_tax_bp integer NOT NULL DEFAULT 1400 CHECK (default_tax_bp BETWEEN 0 AND 10000),
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- A real place with an address (decision O-011). An online store is a
-- product, not a branch.
CREATE TABLE branches (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name       text NOT NULL,
  address    text,
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id)
);

CREATE TABLE memberships (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id),
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('invited', 'active', 'suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, user_id),
  UNIQUE (org_id, id)
);
CREATE INDEX memberships_user_idx ON memberships (user_id);

-- ----------------------------------------------------- roles and access --

CREATE TABLE roles (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  key        text NOT NULL,
  name_ar    text NOT NULL,
  name_en    text NOT NULL,
  is_system  boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, key),
  UNIQUE (org_id, id)
);

CREATE TABLE role_permissions (
  org_id     uuid NOT NULL,
  role_id    uuid NOT NULL,
  permission text NOT NULL,
  PRIMARY KEY (role_id, permission),
  FOREIGN KEY (org_id, role_id) REFERENCES roles (org_id, id) ON DELETE CASCADE
);

-- A role given to a member, either for the whole organization
-- (branch_id null) or for one branch.
CREATE TABLE role_assignments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL,
  membership_id uuid NOT NULL,
  role_id       uuid NOT NULL,
  branch_id     uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, membership_id) REFERENCES memberships (org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, role_id)       REFERENCES roles (org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, branch_id)     REFERENCES branches (org_id, id) ON DELETE CASCADE,
  UNIQUE NULLS NOT DISTINCT (membership_id, role_id, branch_id)
);

-- ------------------------------------------------------------- audit log --

-- Append only: the app role can insert and read, never update or delete.
CREATE TABLE audit_log (
  id            bigserial PRIMARY KEY,
  org_id        uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES users(id),
  action        text NOT NULL,
  entity_type   text NOT NULL,
  entity_id     uuid,
  data          jsonb NOT NULL DEFAULT '{}'::jsonb,
  at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_org_at_idx ON audit_log (org_id, at DESC);

-- -------------------------------------------------------------------- RLS --

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
-- A user sees the current organization, plus the organizations they belong
-- to (so the app can list them in an organization switcher).
CREATE POLICY org_read ON organizations FOR SELECT
  USING (id = app_current_org()
         OR id IN (SELECT org_id FROM memberships WHERE user_id = app_current_user()));
CREATE POLICY org_insert ON organizations FOR INSERT WITH CHECK (id = app_current_org());
CREATE POLICY org_update ON organizations FOR UPDATE
  USING (id = app_current_org()) WITH CHECK (id = app_current_org());

ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;
-- A user can also read their own memberships in other organizations.
CREATE POLICY membership_read ON memberships FOR SELECT
  USING (org_id = app_current_org() OR user_id = app_current_user());
CREATE POLICY membership_write ON memberships FOR INSERT WITH CHECK (org_id = app_current_org());
CREATE POLICY membership_update ON memberships FOR UPDATE
  USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());
CREATE POLICY membership_delete ON memberships FOR DELETE USING (org_id = app_current_org());

-- The plain rule for every other organization table.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['branches', 'roles', 'role_permissions', 'role_assignments', 'audit_log'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org())', t);
  END LOOP;
END $$;

-- ----------------------------------------------------------------- grants --

GRANT SELECT, INSERT, UPDATE, DELETE ON users, sessions, organizations, branches,
  memberships, roles, role_permissions, role_assignments TO lafta_app;
GRANT SELECT, INSERT ON audit_log TO lafta_app;
GRANT USAGE ON SEQUENCE audit_log_id_seq TO lafta_app;
