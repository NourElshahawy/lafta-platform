-- Operations: tasks (with history), recurring tasks, inspection checklists,
-- incidents, an asset register and maintenance work orders.

CREATE TABLE ops_assets (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id       uuid NOT NULL,
  name            text NOT NULL CHECK (length(trim(name)) > 0),
  location        text NOT NULL DEFAULT '',
  serial          text,
  fixed_asset_id  uuid,
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'out_of_service', 'retired')),
  service_every_days integer CHECK (service_every_days > 0),
  last_service_on date,
  created_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id)      REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, fixed_asset_id) REFERENCES fixed_assets (org_id, id),
  UNIQUE (org_id, id)
);

CREATE TABLE ops_recurring_rules (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id    uuid NOT NULL,
  title        text NOT NULL CHECK (length(trim(title)) > 0),
  frequency    text NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly')),
  weekday      integer CHECK (weekday BETWEEN 0 AND 6),        -- 0 = Sunday, for weekly
  day_of_month integer CHECK (day_of_month BETWEEN 1 AND 28),  -- for monthly
  starts_on    date NOT NULL,
  skip_dates   date[] NOT NULL DEFAULT '{}',
  assignee_membership_id uuid,
  priority     text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  is_active    boolean NOT NULL DEFAULT true,
  created_by   uuid NOT NULL REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id)              REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, assignee_membership_id) REFERENCES memberships (org_id, id),
  UNIQUE (org_id, id),
  CHECK (frequency <> 'weekly' OR weekday IS NOT NULL),
  CHECK (frequency <> 'monthly' OR day_of_month IS NOT NULL)
);

CREATE TABLE ops_incidents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id   uuid NOT NULL,
  title       text NOT NULL CHECK (length(trim(title)) > 0),
  description text NOT NULL DEFAULT '',
  -- Every incident is classified, so a security case is never filed as a plain operational one.
  category    text NOT NULL CHECK (category IN ('operational', 'safety', 'security')),
  severity    text NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'resolved')),
  asset_id    uuid,
  owner_membership_id uuid,
  resolution  text,
  resolved_at timestamptz,
  reported_by uuid NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id)           REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, asset_id)            REFERENCES ops_assets (org_id, id),
  FOREIGN KEY (org_id, owner_membership_id) REFERENCES memberships (org_id, id),
  UNIQUE (org_id, id),
  CHECK (status <> 'resolved' OR (resolution IS NOT NULL AND resolved_at IS NOT NULL))
);

CREATE TABLE ops_tasks (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id       uuid NOT NULL,
  title           text NOT NULL CHECK (length(trim(title)) > 0),
  description     text NOT NULL DEFAULT '',
  assignee_membership_id uuid,
  due_on          date,
  priority        text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status          text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'done', 'cancelled')),
  -- A sensitive task cannot be marked done without a note of what was done.
  sensitive       boolean NOT NULL DEFAULT false,
  completion_note text,
  done_at         timestamptz,
  done_by         uuid REFERENCES users(id),
  asset_id        uuid,
  incident_id     uuid,
  rule_id         uuid,
  occurrence_on   date,
  created_by      uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id)              REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, assignee_membership_id) REFERENCES memberships (org_id, id),
  FOREIGN KEY (org_id, asset_id)               REFERENCES ops_assets (org_id, id),
  FOREIGN KEY (org_id, incident_id)            REFERENCES ops_incidents (org_id, id),
  FOREIGN KEY (org_id, rule_id)                REFERENCES ops_recurring_rules (org_id, id),
  -- A recurring rule creates at most one task per date, however often generation runs.
  UNIQUE (org_id, rule_id, occurrence_on),
  UNIQUE (org_id, id),
  CHECK (status <> 'done' OR (done_at IS NOT NULL AND done_by IS NOT NULL)),
  CHECK (NOT (sensitive AND status = 'done') OR length(trim(coalesce(completion_note, ''))) > 0)
);
CREATE INDEX ops_tasks_open_idx ON ops_tasks (org_id, status, due_on);

-- History of a task: created, status changes, comments. Written once.
CREATE TABLE ops_task_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  task_id     uuid NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('created', 'status', 'comment', 'assigned')),
  from_status text,
  to_status   text,
  body        text NOT NULL DEFAULT '',
  created_by  uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, task_id) REFERENCES ops_tasks (org_id, id) ON DELETE CASCADE
);

-- Checklist templates. Items are never edited: a change is a new version,
-- so an inspection done on an old version keeps its questions.
CREATE TABLE inspection_templates (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name       text NOT NULL CHECK (length(trim(name)) > 0),
  version    integer NOT NULL CHECK (version > 0),
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, name, version),
  UNIQUE (org_id, id)
);

CREATE TABLE inspection_template_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL,
  template_id uuid NOT NULL,
  position    integer NOT NULL,
  question    text NOT NULL CHECK (length(trim(question)) > 0),
  kind        text NOT NULL CHECK (kind IN ('pass_fail', 'number')),
  min_value   numeric,
  max_value   numeric,
  FOREIGN KEY (org_id, template_id) REFERENCES inspection_templates (org_id, id) ON DELETE CASCADE,
  UNIQUE (org_id, id),
  CHECK (kind = 'number' OR (min_value IS NULL AND max_value IS NULL))
);

CREATE TABLE inspections (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id    uuid NOT NULL,
  template_id  uuid NOT NULL,
  asset_id     uuid,
  location     text NOT NULL DEFAULT '',
  status       text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
  result       text CHECK (result IN ('pass', 'fail')),
  incomplete_reason text,
  follow_up_task_id uuid,
  started_by   uuid NOT NULL REFERENCES users(id),
  completed_by uuid REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  FOREIGN KEY (org_id, branch_id)         REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, template_id)       REFERENCES inspection_templates (org_id, id),
  FOREIGN KEY (org_id, asset_id)          REFERENCES ops_assets (org_id, id),
  FOREIGN KEY (org_id, follow_up_task_id) REFERENCES ops_tasks (org_id, id),
  UNIQUE (org_id, id),
  CHECK (status <> 'completed' OR (result IS NOT NULL AND completed_at IS NOT NULL))
);

CREATE TABLE inspection_answers (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL,
  inspection_id uuid NOT NULL,
  item_id       uuid NOT NULL,
  passed        boolean NOT NULL,
  value         numeric,
  note          text NOT NULL DEFAULT '',
  FOREIGN KEY (org_id, inspection_id) REFERENCES inspections (org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, item_id)       REFERENCES inspection_template_items (org_id, id),
  UNIQUE (org_id, inspection_id, item_id)
);

CREATE TABLE work_orders (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id     uuid NOT NULL,
  number        text NOT NULL,
  asset_id      uuid NOT NULL,
  problem       text NOT NULL CHECK (length(trim(problem)) > 0),
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'done', 'cancelled')),
  labor_minutes integer NOT NULL DEFAULT 0 CHECK (labor_minutes >= 0),
  notes         text NOT NULL DEFAULT '',
  incident_id   uuid,
  created_by    uuid NOT NULL REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  completed_at  timestamptz,
  FOREIGN KEY (org_id, branch_id)   REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, asset_id)    REFERENCES ops_assets (org_id, id),
  FOREIGN KEY (org_id, incident_id) REFERENCES ops_incidents (org_id, id),
  UNIQUE (org_id, number),
  UNIQUE (org_id, id),
  CHECK (status <> 'done' OR completed_at IS NOT NULL)
);

-- Spare parts: requested by the technician, issued from stock only by someone
-- who may move stock. Issuing takes stock out and posts the cost.
CREATE TABLE work_order_parts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL,
  work_order_id uuid NOT NULL,
  item_id      uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  qty          integer NOT NULL CHECK (qty > 0),
  status       text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'issued', 'cancelled')),
  cost         bigint,
  issued_by    uuid REFERENCES users(id),
  issued_at    timestamptz,
  journal_entry_id uuid,
  FOREIGN KEY (org_id, work_order_id)    REFERENCES work_orders (org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, item_id)          REFERENCES items (org_id, id),
  FOREIGN KEY (org_id, warehouse_id)     REFERENCES warehouses (org_id, id),
  FOREIGN KEY (org_id, journal_entry_id) REFERENCES journal_entries (org_id, id),
  UNIQUE (org_id, id),
  CHECK (status <> 'issued' OR (cost IS NOT NULL AND issued_at IS NOT NULL))
);

ALTER TABLE journal_entries DROP CONSTRAINT journal_entries_source_type_check;
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_source_type_check CHECK (source_type IN (
  'invoice', 'payment', 'manual', 'goods_receipt', 'vendor_bill', 'supplier_payment', 'delivery', 'stock_adjustment',
  'pos_sale', 'pos_close', 'payroll', 'payroll_payment', 'mo_start', 'mo_complete', 'fixed_asset', 'depreciation',
  'maintenance_part'
));

ALTER TABLE stock_moves DROP CONSTRAINT stock_moves_kind_check;
ALTER TABLE stock_moves ADD CONSTRAINT stock_moves_kind_check
  CHECK (kind IN ('receipt', 'delivery', 'transfer', 'adjustment', 'pos', 'consume', 'produce', 'maintenance'));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ops_assets', 'ops_recurring_rules', 'ops_incidents', 'ops_tasks', 'ops_task_events', 'inspection_templates',
    'inspection_template_items', 'inspections', 'inspection_answers', 'work_orders', 'work_order_parts'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org())', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  ops_assets, ops_recurring_rules, ops_incidents, inspections, inspection_answers, work_orders, work_order_parts
TO lafta_app;
GRANT SELECT, INSERT, UPDATE ON ops_tasks TO lafta_app;   -- tasks are cancelled, never deleted
GRANT SELECT, INSERT ON ops_task_events, inspection_template_items TO lafta_app;
GRANT SELECT, INSERT ON inspection_templates TO lafta_app;
GRANT UPDATE (status) ON inspection_templates TO lafta_app;

ALTER TABLE organizations NO FORCE ROW LEVEL SECURITY;
ALTER TABLE accounts NO FORCE ROW LEVEL SECURITY;
ALTER TABLE roles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions NO FORCE ROW LEVEL SECURITY;

INSERT INTO accounts (org_id, code, name_ar, name_en, type)
SELECT o.id, '5107', 'مصروفات الصيانة', 'Maintenance expense', 'expense' FROM organizations o
ON CONFLICT (org_id, code) DO NOTHING;

INSERT INTO role_permissions (org_id, role_id, permission)
SELECT r.org_id, r.id, p.permission
  FROM roles r
  JOIN (VALUES
    ('owner', 'ops.view'), ('owner', 'ops.work'), ('owner', 'ops.manage'),
    ('admin', 'ops.view'), ('admin', 'ops.work'), ('admin', 'ops.manage'),
    ('branch_manager', 'ops.view'), ('branch_manager', 'ops.work'), ('branch_manager', 'ops.manage'),
    ('receptionist', 'ops.view'), ('receptionist', 'ops.work'),
    ('provider', 'ops.view'), ('provider', 'ops.work')
  ) AS p(role_key, permission) ON p.role_key = r.key
 WHERE r.is_system
ON CONFLICT DO NOTHING;

ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
ALTER TABLE accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
