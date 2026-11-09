-- One primary business activity and any number of secondary ones per company
-- (decision D-ORG-002). The list of activities is a starting list in code; the
-- final taxonomy is still an open question, so the database only checks the
-- shape of the key.
--
-- Branches are optional (decision D-ORG-005): nothing here or in the app
-- creates a branch unless the person asks for one.

ALTER TABLE organizations DROP CONSTRAINT organizations_business_type_check;
ALTER TABLE organizations ADD CONSTRAINT organizations_business_type_check CHECK (business_type ~ '^[a-z_]{2,40}$');

CREATE TABLE org_activities (
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  activity   text NOT NULL CHECK (activity ~ '^[a-z_]{2,40}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, activity)
);
ALTER TABLE org_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_activities FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON org_activities USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());
GRANT SELECT, INSERT, DELETE ON org_activities TO lafta_app;
