-- ERP phase 2, review of 6e4ab65 (BLOCK): a right taken away while an operation waited for a lock.
--
-- The rule (src/server/kernel/authorize.ts): an operation that moves money or stock, or decides
-- or runs a manager's approval, reads the member's access at ONE point, its authorization point:
-- it first takes this company's access lock in SHARED mode, then reads the access, and keeps the
-- lock until it commits. Every change of who may do what takes the same lock in EXCLUSIVE mode.
-- So a change of access and an operation that relies on access never overlap: the change waits
-- for every operation already past its authorization point to commit (or roll back), and an
-- operation that reaches its point while a change is waiting or running waits for the change to
-- commit and then reads the new access. No operation commits on a right whose removal committed
-- before it.
--
-- The exclusive side is enforced HERE, for every writer of the tables access is read from, so no
-- path (the service, a script, a direct write by the app role) can change access without it:
--   role_assignments, role_permissions, permission_exceptions   who holds which permission, where
--   memberships                                                 an active member or not
--   product_directory                                           a product switched off takes its permissions
-- The key is the one the access services already take (hashtext(org || 'access')), so the two agree.

CREATE OR REPLACE FUNCTION app_access_lock_key(p_org uuid) RETURNS bigint
LANGUAGE sql IMMUTABLE AS $$ SELECT hashtext(p_org::text || 'access')::bigint $$;

CREATE OR REPLACE FUNCTION app_access_changed() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  o uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.org_id ELSE NEW.org_id END;
BEGIN
  IF o IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(app_access_lock_key(o));
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.org_id IS DISTINCT FROM NEW.org_id AND OLD.org_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(app_access_lock_key(OLD.org_id));
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS access_changed ON role_assignments;
CREATE TRIGGER access_changed BEFORE INSERT OR UPDATE OR DELETE ON role_assignments
  FOR EACH ROW EXECUTE FUNCTION app_access_changed();
DROP TRIGGER IF EXISTS access_changed ON role_permissions;
CREATE TRIGGER access_changed BEFORE INSERT OR UPDATE OR DELETE ON role_permissions
  FOR EACH ROW EXECUTE FUNCTION app_access_changed();
DROP TRIGGER IF EXISTS access_changed ON permission_exceptions;
CREATE TRIGGER access_changed BEFORE INSERT OR UPDATE OR DELETE ON permission_exceptions
  FOR EACH ROW EXECUTE FUNCTION app_access_changed();
DROP TRIGGER IF EXISTS access_changed ON memberships;
CREATE TRIGGER access_changed BEFORE INSERT OR UPDATE OR DELETE ON memberships
  FOR EACH ROW EXECUTE FUNCTION app_access_changed();
DROP TRIGGER IF EXISTS access_changed ON product_directory;
CREATE TRIGGER access_changed BEFORE INSERT OR UPDATE OR DELETE ON product_directory
  FOR EACH ROW EXECUTE FUNCTION app_access_changed();
