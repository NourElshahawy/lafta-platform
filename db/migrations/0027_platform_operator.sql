-- The LAFTA platform operator: the person who runs LAFTA itself, as opposed to
-- the owner of a company that uses it. A first, read-only console.
--
-- Its own authorization domain, separate from company membership:
-- - platform_operators names the accounts. The app role has no right on the
--   table at all: it cannot read it, and nobody can make themselves an
--   operator from the app, the API or sign-up. Rows are written only by the
--   database owner (scripts/platform-operator.ts, run by hand on the server).
-- - Being an operator gives no membership and no row-level access to any
--   company. The console reads through the functions below, which run as the
--   table owner, refuse anyone who is not an active operator, and return
--   counts and company metadata only: no customers, invoices, amounts,
--   salaries, documents, names of employees, or message contents.
-- - Every use is written to platform_audit by the same functions; the app
--   role cannot write, change or delete audit rows directly.
-- What LAFTA staff may see of a company beyond this, impersonation, and any
-- action on a company (suspend, delete, change plan) stay open (Q-UX-02) and
-- are not built.

CREATE TABLE platform_operators (
  user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  note       text NOT NULL DEFAULT '' CHECK (length(note) <= 300),
  granted_by text NOT NULL DEFAULT current_user,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE TABLE platform_audit (
  id               bigserial PRIMARY KEY,
  operator_user_id uuid NOT NULL REFERENCES users(id),
  action           text NOT NULL CHECK (action ~ '^[a-z_.]{2,60}$'),
  detail           jsonb NOT NULL DEFAULT '{}'::jsonb,
  at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX platform_audit_at ON platform_audit (at DESC);

REVOKE ALL ON platform_operators, platform_audit FROM PUBLIC;
REVOKE ALL ON platform_operators, platform_audit FROM lafta_app;

-- The table owner reads company rows only inside platform_snapshot() below.
-- These policies name lafta_owner alone, so they add nothing for the app
-- role, and they apply only while that function has switched them on for the
-- rest of its own statement: outside it the owner still sees no company rows
-- without an organization set, exactly as before.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['organizations', 'branches', 'memberships', 'subscriptions', 'audit_log', 'message_outbox', 'ocr_usage', 'marketplace_listings'] LOOP
    EXECUTE format('CREATE POLICY platform_owner_read ON %I FOR SELECT TO lafta_owner USING (current_setting(''app.platform_read'', true) = ''on'')', t);
  END LOOP;
END $$;

CREATE FUNCTION app_is_platform_operator() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM platform_operators WHERE user_id = app_current_user() AND revoked_at IS NULL)
$$;

CREATE FUNCTION platform_require_operator() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app_is_platform_operator() THEN
    RAISE EXCEPTION 'platform operator only' USING ERRCODE = '42501';
  END IF;
  RETURN app_current_user();
END $$;

/** Writes one audit row for the signed-in operator. */
CREATE FUNCTION platform_log(p_action text, p_detail jsonb DEFAULT '{}'::jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO platform_audit (operator_user_id, action, detail) VALUES (platform_require_operator(), p_action, coalesce(p_detail, '{}'::jsonb));
END $$;

/** The latest audit rows, with the operator's name. */
CREATE FUNCTION platform_audit_recent(p_limit integer DEFAULT 50)
RETURNS TABLE (at timestamptz, operator text, action text, detail jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM platform_require_operator();
  RETURN QUERY
    SELECT a.at, u.name, a.action, a.detail FROM platform_audit a JOIN users u ON u.id = a.operator_user_id
     ORDER BY a.at DESC LIMIT least(greatest(p_limit, 1), 200);
END $$;

/**
 * Everything the console shows, as counts and company metadata. Nothing in
 * here is a customer, an amount of money, a document or a person's name
 * (other than the company's own name).
 */
CREATE FUNCTION platform_snapshot() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE result jsonb;
BEGIN
  PERFORM platform_require_operator();
  -- Opens the owner-only read policies for the query below, and closes them again before returning.
  PERFORM set_config('app.platform_read', 'on', true);
  SELECT jsonb_build_object(
    'totals', jsonb_build_object(
      'companies', (SELECT count(*) FROM organizations),
      'companiesNew30d', (SELECT count(*) FROM organizations WHERE created_at > now() - interval '30 days'),
      'accounts', (SELECT count(*) FROM users),
      'accountsNew30d', (SELECT count(*) FROM users WHERE created_at > now() - interval '30 days'),
      'activeMembers', (SELECT count(*) FROM memberships WHERE status = 'active'),
      'branches', (SELECT count(*) FROM branches),
      'openSessions', (SELECT count(*) FROM sessions WHERE expires_at > now()),
      'operators', (SELECT count(*) FROM platform_operators WHERE revoked_at IS NULL)
    ),
    'companies', coalesce((
      SELECT jsonb_agg(c ORDER BY c->>'createdAt' DESC) FROM (
        SELECT jsonb_build_object(
          'id', o.id, 'name', o.name, 'activity', o.business_type, 'createdAt', o.created_at,
          'plan', s.plan, 'planStatus', s.status, 'trialEndsAt', s.trial_ends_at, 'periodEnd', s.current_period_end,
          'branches', (SELECT count(*) FROM branches b WHERE b.org_id = o.id),
          'members', (SELECT count(*) FROM memberships m WHERE m.org_id = o.id AND m.status = 'active'),
          'invited', (SELECT count(*) FROM memberships m WHERE m.org_id = o.id AND m.status = 'invited'),
          'suspended', (SELECT count(*) FROM memberships m WHERE m.org_id = o.id AND m.status = 'suspended'),
          'productsOff', coalesce((SELECT jsonb_agg(d.product ORDER BY d.product) FROM product_directory d WHERE d.org_id = o.id AND NOT d.enabled), '[]'::jsonb),
          'storePublished', coalesce((SELECT d.is_published FROM store_directory d WHERE d.org_id = o.id), false),
          'sitePublished', coalesce((SELECT d.is_published FROM site_directory d WHERE d.org_id = o.id), false),
          'listed', coalesce((SELECT l.is_listed FROM marketplace_listings l WHERE l.org_id = o.id), false),
          'actions30d', (SELECT count(*) FROM audit_log a WHERE a.org_id = o.id AND a.at > now() - interval '30 days'),
          'lastActionAt', (SELECT max(a.at) FROM audit_log a WHERE a.org_id = o.id),
          'readingsThisMonth', (SELECT count(*) FROM ocr_usage u WHERE u.org_id = o.id AND u.outcome = 'read' AND u.created_at >= date_trunc('month', now()))
        ) AS c
        FROM organizations o LEFT JOIN subscriptions s ON s.org_id = o.id
      ) x), '[]'::jsonb),
    'queues', jsonb_build_object(
      'whatsapp', coalesce((SELECT jsonb_object_agg(status, n) FROM (SELECT status, count(*) AS n FROM message_outbox GROUP BY status) q), '{}'::jsonb),
      'mail', coalesce((SELECT jsonb_object_agg(status, n) FROM (SELECT status, count(*) AS n FROM mail_outbox GROUP BY status) q), '{}'::jsonb)
    ),
    'policyApprovals', coalesce((
      SELECT jsonb_agg(jsonb_build_object('policy', p.policy_key, 'allCompanies', p.for_org IS NULL, 'version', p.policy_version,
                                          'recordedAt', p.recorded_at, 'revoked', p.revoked_at IS NOT NULL) ORDER BY p.recorded_at DESC)
        FROM platform_policy_approvals p), '[]'::jsonb)
  ) INTO result;
  PERFORM set_config('app.platform_read', '', true);
  RETURN result;
END $$;

REVOKE ALL ON FUNCTION app_is_platform_operator(), platform_require_operator(), platform_log(text, jsonb), platform_audit_recent(integer), platform_snapshot() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_is_platform_operator(), platform_log(text, jsonb), platform_audit_recent(integer), platform_snapshot() TO lafta_app;
