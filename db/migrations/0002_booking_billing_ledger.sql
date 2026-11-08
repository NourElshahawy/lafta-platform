-- 0002 First slice for clinics and salons:
-- catalog -> booking -> invoice -> payment -> journal entry -> dashboard.
--
-- Money is stored as whole piasters (bigint) in the organization's currency.
-- Tax rates are basis points: 1400 = 14%.

-- ----------------------------------------------------------------- ledger --

CREATE TABLE accounts (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  code       text NOT NULL,
  name_ar    text NOT NULL,
  name_en    text NOT NULL,
  type       text NOT NULL CHECK (type IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, code),
  UNIQUE (org_id, id)
);

-- A closed period rejects any posting dated inside it.
CREATE TABLE accounting_periods (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  starts_on  date NOT NULL,
  ends_on    date NOT NULL,
  closed_at  timestamptz,
  closed_by  uuid REFERENCES users(id),
  CHECK (ends_on >= starts_on),
  EXCLUDE USING gist (org_id WITH =, daterange(starts_on, ends_on, '[]') WITH &&)
);

CREATE TABLE journal_entries (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id   uuid,
  entry_date  date NOT NULL,
  memo        text NOT NULL DEFAULT '',
  source_type text NOT NULL CHECK (source_type IN ('invoice', 'payment', 'manual')),
  source_id   uuid,
  status      text NOT NULL CHECK (status IN ('draft', 'posted')),
  created_by  uuid NOT NULL REFERENCES users(id),
  approved_by uuid REFERENCES users(id),
  posted_at   timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id) REFERENCES branches (org_id, id),
  UNIQUE (org_id, id),
  CHECK (status = 'draft' OR posted_at IS NOT NULL),
  -- Decision O-015: a manual entry is posted only after someone other than
  -- its author approves it. Enforced here, not only in the app.
  CONSTRAINT manual_entry_needs_second_person CHECK (
    source_type <> 'manual' OR status <> 'posted'
    OR (approved_by IS NOT NULL AND approved_by <> created_by)
  )
);
CREATE INDEX journal_entries_org_date_idx ON journal_entries (org_id, entry_date);
CREATE UNIQUE INDEX journal_entries_source_key ON journal_entries (org_id, source_type, source_id)
  WHERE source_id IS NOT NULL;

CREATE TABLE journal_lines (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL,
  entry_id   uuid NOT NULL,
  account_id uuid NOT NULL,
  debit      bigint NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit     bigint NOT NULL DEFAULT 0 CHECK (credit >= 0),
  memo       text NOT NULL DEFAULT '',
  FOREIGN KEY (org_id, entry_id)   REFERENCES journal_entries (org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, account_id) REFERENCES accounts (org_id, id),
  CHECK ((debit > 0) <> (credit > 0))  -- exactly one side per line
);
CREATE INDEX journal_lines_entry_idx ON journal_lines (entry_id);
CREATE INDEX journal_lines_account_idx ON journal_lines (org_id, account_id);

-- A posted entry must balance and must have lines. Checked at commit, so an
-- entry and its lines can be written in any order inside one transaction.
CREATE FUNCTION journal_check_balanced() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  eid uuid;
  st text;
  dr bigint;
  cr bigint;
BEGIN
  IF TG_TABLE_NAME = 'journal_entries' THEN
    eid := NEW.id;
  ELSIF TG_OP = 'DELETE' THEN
    eid := OLD.entry_id;
  ELSE
    eid := NEW.entry_id;
  END IF;

  SELECT status INTO st FROM journal_entries WHERE id = eid;
  IF st IS DISTINCT FROM 'posted' THEN
    RETURN NULL;
  END IF;

  SELECT coalesce(sum(debit), 0), coalesce(sum(credit), 0) INTO dr, cr
    FROM journal_lines WHERE entry_id = eid;
  IF dr = 0 OR dr <> cr THEN
    RAISE EXCEPTION 'journal entry % is not balanced (debit %, credit %)', eid, dr, cr
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER journal_lines_balanced
  AFTER INSERT OR UPDATE OR DELETE ON journal_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION journal_check_balanced();
CREATE CONSTRAINT TRIGGER journal_entries_balanced
  AFTER INSERT OR UPDATE ON journal_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION journal_check_balanced();

-- Posted entries are history: no edits, no deletes, no new lines. Mistakes
-- are fixed with a reversing entry. Also blocks posting into a closed period.
-- To post: insert the entry as draft, insert its lines, then set it posted.
CREATE FUNCTION journal_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  st text;
BEGIN
  IF TG_TABLE_NAME = 'journal_entries' THEN
    IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.status = 'posted' THEN
      RAISE EXCEPTION 'posted journal entry % cannot be changed', OLD.id USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.status = 'posted' AND EXISTS (
      SELECT 1 FROM accounting_periods p
       WHERE p.org_id = NEW.org_id AND p.closed_at IS NOT NULL
         AND NEW.entry_date BETWEEN p.starts_on AND p.ends_on
    ) THEN
      RAISE EXCEPTION 'period containing % is closed', NEW.entry_date USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  -- journal_lines
  SELECT status INTO st FROM journal_entries
   WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.entry_id ELSE NEW.entry_id END;
  IF st = 'posted' THEN
    RAISE EXCEPTION 'lines of a posted journal entry cannot be changed' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

CREATE TRIGGER journal_entries_guard BEFORE INSERT OR UPDATE OR DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION journal_guard();
CREATE TRIGGER journal_lines_guard BEFORE INSERT OR UPDATE OR DELETE ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION journal_guard();

-- ---------------------------------------------------------------- catalog --

CREATE TABLE customers (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name       text NOT NULL,
  phone      text,
  email      text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id)
);

CREATE TABLE services (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name         text NOT NULL,
  duration_min integer NOT NULL CHECK (duration_min BETWEEN 5 AND 1440),
  price        bigint NOT NULL CHECK (price >= 0),
  tax_bp       integer NOT NULL CHECK (tax_bp BETWEEN 0 AND 10000),
  is_active    boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id)
);

-- The person (doctor, stylist) a booking is with. May or may not have a
-- login (membership_id).
CREATE TABLE providers (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id     uuid NOT NULL,
  membership_id uuid,
  name          text NOT NULL,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id)     REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, membership_id) REFERENCES memberships (org_id, id),
  UNIQUE (org_id, id)
);

-- ---------------------------------------------------------------- booking --

CREATE TABLE bookings (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id   uuid NOT NULL,
  customer_id uuid NOT NULL,
  service_id  uuid NOT NULL,
  provider_id uuid NOT NULL,
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz NOT NULL,
  status      text NOT NULL DEFAULT 'confirmed'
              CHECK (status IN ('confirmed', 'completed', 'cancelled', 'no_show')),
  price       bigint NOT NULL CHECK (price >= 0),   -- copied from the service at booking time
  tax_bp      integer NOT NULL CHECK (tax_bp BETWEEN 0 AND 10000),
  notes       text NOT NULL DEFAULT '',
  created_by  uuid NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id)   REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, customer_id) REFERENCES customers (org_id, id),
  FOREIGN KEY (org_id, service_id)  REFERENCES services (org_id, id),
  FOREIGN KEY (org_id, provider_id) REFERENCES providers (org_id, id),
  UNIQUE (org_id, id),
  CHECK (ends_at > starts_at),
  -- No double booking: one provider cannot have two live bookings that
  -- overlap, even if two requests arrive at the same moment.
  CONSTRAINT bookings_no_overlap EXCLUDE USING gist (
    provider_id WITH =, tstzrange(starts_at, ends_at) WITH &&
  ) WHERE (status IN ('confirmed', 'completed'))
);
CREATE INDEX bookings_org_start_idx ON bookings (org_id, starts_at);

-- ---------------------------------------------------------------- billing --

-- Gap-free invoice numbers per organization per year. The counter row is
-- locked by UPDATE ... RETURNING, so two invoices never get the same number,
-- and a rolled-back transaction gives its number back.
CREATE TABLE invoice_counters (
  org_id      uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  year        integer NOT NULL,
  last_number integer NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, year)
);

CREATE TABLE invoices (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id        uuid NOT NULL,
  number           text NOT NULL,
  year             integer NOT NULL,
  seq              integer NOT NULL,
  customer_id      uuid NOT NULL,
  booking_id       uuid,
  issue_date       date NOT NULL,
  currency         char(3) NOT NULL,
  subtotal         bigint NOT NULL CHECK (subtotal >= 0),
  tax              bigint NOT NULL CHECK (tax >= 0),
  total            bigint NOT NULL CHECK (total = subtotal + tax),
  paid             bigint NOT NULL DEFAULT 0 CHECK (paid >= 0 AND paid <= total),
  status           text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'paid')),
  journal_entry_id uuid,
  created_by       uuid NOT NULL REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id)        REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, customer_id)      REFERENCES customers (org_id, id),
  FOREIGN KEY (org_id, booking_id)       REFERENCES bookings (org_id, id),
  FOREIGN KEY (org_id, journal_entry_id) REFERENCES journal_entries (org_id, id),
  UNIQUE (org_id, number),
  UNIQUE (org_id, year, seq),
  UNIQUE (org_id, booking_id),
  UNIQUE (org_id, id),
  CHECK ((status = 'paid') = (paid = total))
);

CREATE TABLE invoice_lines (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL,
  invoice_id  uuid NOT NULL,
  description text NOT NULL,
  quantity    integer NOT NULL CHECK (quantity > 0),
  unit_price  bigint NOT NULL CHECK (unit_price >= 0),
  tax_bp      integer NOT NULL CHECK (tax_bp BETWEEN 0 AND 10000),
  subtotal    bigint NOT NULL,
  tax         bigint NOT NULL,
  FOREIGN KEY (org_id, invoice_id) REFERENCES invoices (org_id, id) ON DELETE CASCADE
);

CREATE TABLE payments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id        uuid NOT NULL,
  invoice_id       uuid NOT NULL,
  amount           bigint NOT NULL CHECK (amount > 0),
  method           text NOT NULL CHECK (method IN ('cash', 'card', 'transfer')),
  received_at      timestamptz NOT NULL DEFAULT now(),
  idempotency_key  text,
  journal_entry_id uuid,
  created_by       uuid NOT NULL REFERENCES users(id),
  FOREIGN KEY (org_id, branch_id)        REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, invoice_id)       REFERENCES invoices (org_id, id),
  FOREIGN KEY (org_id, journal_entry_id) REFERENCES journal_entries (org_id, id),
  UNIQUE (org_id, idempotency_key)
);
CREATE INDEX payments_org_received_idx ON payments (org_id, received_at);

-- -------------------------------------------------------------------- RLS --

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['accounts', 'accounting_periods', 'journal_entries', 'journal_lines',
                           'customers', 'services', 'providers', 'bookings',
                           'invoice_counters', 'invoices', 'invoice_lines', 'payments'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org())', t);
  END LOOP;
END $$;

-- ----------------------------------------------------------------- grants --

GRANT SELECT, INSERT, UPDATE, DELETE ON accounts, accounting_periods, journal_entries, journal_lines,
  customers, services, providers, bookings, invoice_counters, invoices, invoice_lines, payments
  TO lafta_app;
