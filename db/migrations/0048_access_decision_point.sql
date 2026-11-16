-- ERP phase 2, review of 93c3b1d (BLOCK): one decision point per transaction, for operations AND for
-- changes of access, with one lock order and one decision time (src/server/kernel/authorize.ts).
--
-- 1. The decision time. now() is the time the TRANSACTION began, so a right or an approval that
--    expired while the transaction waited for the access lock still looked valid. The decision
--    point (authorize) reads the clock AFTER the lock and stores it in the transaction
--    (app.decision_at); every expiry that decides access or an approval is compared with
--    app_decision_time(). Outside a decision point it is the clock, never the transaction start.
--
-- 2. One lock order. A change of access takes the company's access lock BEFORE any row of an access
--    table: the service at its decision point, and any other writer by the statement trigger below,
--    which runs before the statement touches a row. (The row trigger of 0047 ran after PostgreSQL had
--    locked the row: a direct UPDATE of a membership took the row, then the access lock, while the
--    service took the access lock, then the row: 40P01.) The row trigger stays for a writer with no
--    company set (the database owner); it is a no-op when the lock is already held.
--
-- 3. No upgrade. A transaction that took the access lock SHARED to operate never changes access in
--    the same transaction (shared then exclusive in two transactions is a deadlock): the trigger
--    refuses it at once with 55000, instead of letting it wait.

CREATE OR REPLACE FUNCTION app_decision_time() RETURNS timestamptz
LANGUAGE sql VOLATILE AS $$
  SELECT coalesce(nullif(current_setting('app.decision_at', true), '')::timestamptz, clock_timestamp())
$$;

CREATE OR REPLACE FUNCTION app_access_change_first() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('app.access_mode', true) = 'operate' THEN
    RAISE EXCEPTION 'a transaction that operates on access it has read may not change access (%)', TG_TABLE_NAME
      USING ERRCODE = '55000';
  END IF;
  IF app_current_org() IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(app_access_lock_key(app_current_org()));
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS access_change_first ON role_assignments;
CREATE TRIGGER access_change_first BEFORE INSERT OR UPDATE OR DELETE ON role_assignments
  FOR EACH STATEMENT EXECUTE FUNCTION app_access_change_first();
DROP TRIGGER IF EXISTS access_change_first ON role_permissions;
CREATE TRIGGER access_change_first BEFORE INSERT OR UPDATE OR DELETE ON role_permissions
  FOR EACH STATEMENT EXECUTE FUNCTION app_access_change_first();
DROP TRIGGER IF EXISTS access_change_first ON permission_exceptions;
CREATE TRIGGER access_change_first BEFORE INSERT OR UPDATE OR DELETE ON permission_exceptions
  FOR EACH STATEMENT EXECUTE FUNCTION app_access_change_first();
DROP TRIGGER IF EXISTS access_change_first ON memberships;
CREATE TRIGGER access_change_first BEFORE INSERT OR UPDATE OR DELETE ON memberships
  FOR EACH STATEMENT EXECUTE FUNCTION app_access_change_first();
DROP TRIGGER IF EXISTS access_change_first ON product_directory;
CREATE TRIGGER access_change_first BEFORE INSERT OR UPDATE OR DELETE ON product_directory
  FOR EACH STATEMENT EXECUTE FUNCTION app_access_change_first();
