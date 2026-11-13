-- 0023 Policy approvals recorded by the LAFTA platform, not by a company.
--
-- Some switches must stay off until a policy is approved outside the app (the
-- founder and an accountant sign it). Returns posting is the first: holding
-- org.manage in a company is not enough to turn it on (audit P0-2).
--
-- A row here is that recorded approval. The app role can only read it; rows
-- are written by the platform operator with scripts/approve-policy.ts as the
-- owner role, after the approval exists. for_org NULL means every company;
-- otherwise one company. This is platform data, not a company's data, so it
-- has no row level security (like users), and its column is not "org_id".
CREATE TABLE platform_policy_approvals (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_key          text NOT NULL CHECK (policy_key IN ('returns.posting')),
  for_org             uuid REFERENCES organizations(id) ON DELETE CASCADE,
  policy_version      text NOT NULL CHECK (length(policy_version) BETWEEN 1 AND 40),
  founder_approval    text NOT NULL CHECK (length(founder_approval) BETWEEN 3 AND 200),
  accountant_approval text NOT NULL CHECK (length(accountant_approval) BETWEEN 3 AND 200),
  reference           text NOT NULL CHECK (length(reference) BETWEEN 3 AND 300),
  recorded_by         text NOT NULL DEFAULT current_user,
  recorded_at         timestamptz NOT NULL DEFAULT now(),
  revoked_at          timestamptz
);
CREATE INDEX platform_policy_approvals_key_idx ON platform_policy_approvals (policy_key, for_org);

GRANT SELECT ON platform_policy_approvals TO lafta_app;

CREATE FUNCTION app_policy_approved(p_key text, p_org uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM platform_policy_approvals
     WHERE policy_key = p_key AND revoked_at IS NULL AND (for_org IS NULL OR for_org = p_org)
  )
$$;

-- The database refuses to switch returns posting on without that approval,
-- whoever asks and whichever way (screen, API or a direct query).
CREATE FUNCTION app_return_settings_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.posting_enabled AND NOT app_policy_approved('returns.posting', NEW.org_id) THEN
    RAISE EXCEPTION 'returns posting needs a recorded policy approval' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER return_settings_guard BEFORE INSERT OR UPDATE ON return_settings
  FOR EACH ROW EXECUTE FUNCTION app_return_settings_guard();
