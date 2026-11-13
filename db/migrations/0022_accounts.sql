-- 0022 Account lifecycle: change password, recover an account, invite team
-- members. Links carry a random token; only its sha256 is stored. Every link
-- expires and works once. Mail is written to a local outbox: nothing is sent
-- by a real mail service unless the founder approves one (D-COST-001).

ALTER TABLE users ADD COLUMN password_changed_at timestamptz;

-- Recovery links. Not per organization (a person can belong to many), so no RLS,
-- like users and sessions.
CREATE TABLE password_resets (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX password_resets_user_idx ON password_resets (user_id);

-- Invitations to join one organization.
CREATE TABLE invitations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL,
  token_hash    text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  invited_by    uuid NOT NULL REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  accepted_at   timestamptz,
  revoked_at    timestamptz,
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, membership_id) REFERENCES memberships (org_id, id) ON DELETE CASCADE,
  CHECK (expires_at > created_at),
  CHECK (accepted_at IS NULL OR revoked_at IS NULL)
);
CREATE INDEX invitations_membership_idx ON invitations (org_id, membership_id);

-- Lets an invitation link find its organization. Holds nothing else.
CREATE TABLE invitation_directory (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE
);

ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON invitations USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());

ALTER TABLE invitation_directory ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitation_directory FORCE ROW LEVEL SECURITY;
CREATE POLICY directory_read ON invitation_directory FOR SELECT USING (true);
CREATE POLICY directory_insert ON invitation_directory FOR INSERT WITH CHECK (org_id = app_current_org());
CREATE POLICY directory_delete ON invitation_directory FOR DELETE USING (org_id = app_current_org());

-- What mail the app produced and what happened to it. The message itself
-- (which holds the link) is never stored here.
CREATE TABLE mail_outbox (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  to_email      text NOT NULL,
  template      text NOT NULL,
  driver        text NOT NULL,
  status        text NOT NULL CHECK (status IN ('pending', 'delivered', 'held', 'failed')),
  note          text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  delivered_at  timestamptz
);
CREATE INDEX mail_outbox_created_idx ON mail_outbox (created_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON password_resets TO lafta_app;
GRANT SELECT, INSERT ON invitations TO lafta_app;
GRANT UPDATE (accepted_at, revoked_at) ON invitations TO lafta_app;
GRANT SELECT, INSERT, DELETE ON invitation_directory TO lafta_app;
GRANT SELECT, INSERT, UPDATE ON mail_outbox TO lafta_app;
