-- Notifications, outside messages, integrations, and LAFTA plans.
--
-- Notifications: one row per member who should know (by permission and
-- branch). Each member sees only their own.
--
-- Message outbox: messages to customers (WhatsApp) are written here first and
-- sent afterwards. A failed send never changes the booking or order behind it.
--
-- Integrations: a company's own accounts with outside services (WhatsApp
-- Business, Paymob). Secrets are stored encrypted by the app; the database
-- never sees them in plain text.
--
-- Plans: what the company subscribed to with LAFTA, and its limits. This is
-- LAFTA's subscription, separate from the company's own sales.
--
-- Scheduler directory: which organizations have background work due. It holds
-- organization ids and times only, so the scheduled job can find them.

CREATE TABLE notifications (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL,
  kind          text NOT NULL CHECK (kind ~ '^[a-z_]{2,40}$'),
  title         text NOT NULL CHECK (length(trim(title)) > 0 AND length(title) <= 200),
  body          text NOT NULL DEFAULT '' CHECK (length(body) <= 1000),
  href          text NOT NULL DEFAULT '' CHECK (href = '' OR href ~ '^/app(/[A-Za-z0-9/_?=&.-]*)?$'),
  created_at    timestamptz NOT NULL DEFAULT now(),
  read_at       timestamptz,
  FOREIGN KEY (org_id, membership_id) REFERENCES memberships (org_id, id) ON DELETE CASCADE
);
CREATE INDEX notifications_member_idx ON notifications (org_id, membership_id, created_at DESC);

CREATE TABLE message_outbox (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id              uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  channel             text NOT NULL CHECK (channel IN ('whatsapp')),
  to_phone            text NOT NULL CHECK (to_phone ~ '^\+?\d{8,15}$'),
  kind                text NOT NULL CHECK (kind IN ('booking_reminder', 'order_update')),
  ref_id              uuid NOT NULL,
  params              jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(params) = 'array'),
  status              text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts            integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error          text,
  provider_message_id text,
  send_after          timestamptz NOT NULL DEFAULT now(),
  sent_at             timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  -- One message per thing it is about: running the job again never sends twice.
  UNIQUE (org_id, kind, ref_id)
);
CREATE INDEX message_outbox_due_idx ON message_outbox (org_id, status, send_after);

CREATE TABLE integrations (
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  provider    text NOT NULL CHECK (provider IN ('whatsapp', 'paymob')),
  config      jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(config) = 'object'),
  secret_enc  text,
  secret_hint text NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT 'unverified' CHECK (status IN ('unverified', 'connected', 'failed')),
  last_error  text,
  verified_at timestamptz,
  updated_by  uuid NOT NULL REFERENCES users(id),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, provider)
);

CREATE TABLE subscriptions (
  org_id             uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  plan               text NOT NULL CHECK (plan IN ('trial', 'starter', 'growth', 'pro')),
  status             text NOT NULL CHECK (status IN ('trialing', 'active', 'past_due', 'cancelled')),
  trial_ends_at      timestamptz,
  current_period_end timestamptz,
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'trialing' OR trial_ends_at IS NOT NULL)
);

CREATE TABLE scheduler_directory (
  org_id uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  due_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['notifications', 'message_outbox', 'integrations', 'subscriptions'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org())', t);
  END LOOP;
END $$;
ALTER TABLE scheduler_directory ENABLE ROW LEVEL SECURITY;
ALTER TABLE scheduler_directory FORCE ROW LEVEL SECURITY;
CREATE POLICY directory_read ON scheduler_directory FOR SELECT USING (true);
CREATE POLICY directory_insert ON scheduler_directory FOR INSERT WITH CHECK (org_id = app_current_org());
CREATE POLICY directory_update ON scheduler_directory FOR UPDATE USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());

GRANT SELECT, INSERT ON notifications TO lafta_app;
GRANT UPDATE (read_at) ON notifications TO lafta_app;
GRANT SELECT, INSERT ON message_outbox TO lafta_app;
GRANT UPDATE (status, attempts, last_error, provider_message_id, send_after, sent_at) ON message_outbox TO lafta_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON integrations TO lafta_app;
-- The app creates the trial; only LAFTA changes a plan (scripts/set-plan.ts, as the database owner).
GRANT SELECT, INSERT ON subscriptions TO lafta_app;
GRANT SELECT, INSERT, UPDATE ON scheduler_directory TO lafta_app;

-- Existing companies start a 14-day trial and join the scheduler.
ALTER TABLE organizations NO FORCE ROW LEVEL SECURITY;
ALTER TABLE subscriptions NO FORCE ROW LEVEL SECURITY;
ALTER TABLE scheduler_directory NO FORCE ROW LEVEL SECURITY;
INSERT INTO subscriptions (org_id, plan, status, trial_ends_at)
SELECT id, 'trial', 'trialing', now() + interval '14 days' FROM organizations ON CONFLICT DO NOTHING;
INSERT INTO scheduler_directory (org_id) SELECT id FROM organizations ON CONFLICT DO NOTHING;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
ALTER TABLE subscriptions FORCE ROW LEVEL SECURITY;
ALTER TABLE scheduler_directory FORCE ROW LEVEL SECURITY;

ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;
INSERT INTO role_permissions (org_id, role_id, permission)
SELECT r.org_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES ('owner', 'integrations.manage'), ('admin', 'integrations.manage')) AS p(role_key, permission) ON p.role_key = r.key
 WHERE r.is_system
ON CONFLICT DO NOTHING;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
