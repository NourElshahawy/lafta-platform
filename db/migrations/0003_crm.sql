-- 0003 CRM: leads, opportunities (pipeline), activities, support tickets.
-- The customer record stays in `customers` (one source of truth per
-- organization); CRM tables point at it.

ALTER TABLE customers ADD COLUMN source text;
ALTER TABLE customers ADD COLUMN notes text NOT NULL DEFAULT '';

-- A person who showed interest but is not a customer yet.
CREATE TABLE crm_leads (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name           text NOT NULL,
  phone          text,
  email          text,
  source         text NOT NULL DEFAULT 'other'
                 CHECK (source IN ('walk_in', 'phone', 'whatsapp', 'website', 'social', 'referral', 'other')),
  interest       text NOT NULL DEFAULT '',
  status         text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'qualified', 'converted', 'lost')),
  lost_reason    text,
  owner_membership_id uuid,
  customer_id    uuid,     -- set when converted
  created_by     uuid NOT NULL REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, owner_membership_id) REFERENCES memberships (org_id, id),
  FOREIGN KEY (org_id, customer_id) REFERENCES customers (org_id, id),
  UNIQUE (org_id, id),
  CHECK (status <> 'lost' OR lost_reason IS NOT NULL),
  CHECK (status <> 'converted' OR customer_id IS NOT NULL)
);
CREATE INDEX crm_leads_org_status_idx ON crm_leads (org_id, status);

-- A possible sale with a value, moving through stages until won or lost.
-- Moving a stage never creates an invoice by itself (CRM-03).
CREATE TABLE crm_opportunities (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  customer_id    uuid NOT NULL,
  lead_id        uuid,
  title          text NOT NULL,
  value          bigint NOT NULL DEFAULT 0 CHECK (value >= 0),   -- piasters
  stage          text NOT NULL DEFAULT 'new' CHECK (stage IN ('new', 'qualified', 'quoted', 'won', 'lost')),
  probability    integer NOT NULL DEFAULT 10 CHECK (probability BETWEEN 0 AND 100),
  expected_close date,
  close_reason   text,
  owner_membership_id uuid,
  closed_at      timestamptz,
  created_by     uuid NOT NULL REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, customer_id) REFERENCES customers (org_id, id),
  FOREIGN KEY (org_id, lead_id) REFERENCES crm_leads (org_id, id),
  FOREIGN KEY (org_id, owner_membership_id) REFERENCES memberships (org_id, id),
  UNIQUE (org_id, id),
  -- A closed deal records why (CRM-03: "closes with a recorded reason").
  CHECK (stage NOT IN ('won', 'lost') OR (close_reason IS NOT NULL AND closed_at IS NOT NULL))
);
CREATE INDEX crm_opportunities_org_stage_idx ON crm_opportunities (org_id, stage);

-- Calls, follow-ups and meetings with a customer.
CREATE TABLE crm_activities (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  customer_id   uuid NOT NULL,
  opportunity_id uuid,
  kind          text NOT NULL CHECK (kind IN ('call', 'meeting', 'follow_up', 'note')),
  subject       text NOT NULL,
  due_at        timestamptz,
  done_at       timestamptz,
  assignee_membership_id uuid,
  created_by    uuid NOT NULL REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, customer_id) REFERENCES customers (org_id, id),
  FOREIGN KEY (org_id, opportunity_id) REFERENCES crm_opportunities (org_id, id),
  FOREIGN KEY (org_id, assignee_membership_id) REFERENCES memberships (org_id, id)
);
CREATE INDEX crm_activities_org_due_idx ON crm_activities (org_id, due_at) WHERE done_at IS NULL;

CREATE TABLE crm_tickets (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  customer_id   uuid NOT NULL,
  subject       text NOT NULL,
  body          text NOT NULL DEFAULT '',
  channel       text NOT NULL DEFAULT 'phone' CHECK (channel IN ('phone', 'whatsapp', 'email', 'walk_in', 'website')),
  priority      text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  resolution    text,
  owner_membership_id uuid,
  resolved_at   timestamptz,
  created_by    uuid NOT NULL REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, customer_id) REFERENCES customers (org_id, id),
  FOREIGN KEY (org_id, owner_membership_id) REFERENCES memberships (org_id, id),
  CHECK (status NOT IN ('resolved', 'closed') OR resolution IS NOT NULL)
);
CREATE INDEX crm_tickets_org_status_idx ON crm_tickets (org_id, status);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['crm_leads', 'crm_opportunities', 'crm_activities', 'crm_tickets'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org())', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON crm_leads, crm_opportunities, crm_activities, crm_tickets TO lafta_app;

-- Give the new CRM permissions to the system roles of organizations that
-- already exist. role_permissions forces RLS even for its owner, so lift
-- that for this one statement and restore it.
ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;
INSERT INTO role_permissions (org_id, role_id, permission)
SELECT r.org_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES
    ('owner', 'crm.view'), ('owner', 'crm.manage'),
    ('admin', 'crm.view'), ('admin', 'crm.manage'),
    ('branch_manager', 'crm.view'), ('branch_manager', 'crm.manage'),
    ('receptionist', 'crm.view'), ('receptionist', 'crm.manage')
  ) AS p(role_key, permission) ON p.role_key = r.key
 WHERE r.is_system
ON CONFLICT DO NOTHING;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
