-- Individual permission exceptions next to roles (decisions D-ORG-016/017).
--
-- An exception gives (allow) or takes away (deny) one permission from one
-- member, for the whole company (branch_id NULL) or one branch. An explicit
-- deny always wins over any allow, from a role or an exception. Without any
-- valid allow the action is refused. An exception can expire.
--
-- Members never edit their own exceptions (no self-elevation, D-ORG-021).
CREATE TABLE permission_exceptions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL,
  permission    text NOT NULL CHECK (permission ~ '^[a-z_]+\.[a-z_]+$'),
  effect        text NOT NULL CHECK (effect IN ('allow', 'deny')),
  branch_id     uuid,
  reason        text NOT NULL DEFAULT '' CHECK (length(reason) <= 300),
  expires_at    timestamptz,
  granted_by    uuid NOT NULL REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, membership_id) REFERENCES memberships (org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, branch_id) REFERENCES branches (org_id, id)
);
-- One exception per member, permission and place.
CREATE UNIQUE INDEX permission_exceptions_one ON permission_exceptions (org_id, membership_id, permission, coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid));
ALTER TABLE permission_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE permission_exceptions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON permission_exceptions USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());
GRANT SELECT, INSERT, DELETE ON permission_exceptions TO lafta_app;
GRANT UPDATE (effect, reason, expires_at, granted_by, created_at) ON permission_exceptions TO lafta_app;
