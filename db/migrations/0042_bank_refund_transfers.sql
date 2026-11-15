-- ERP phase 2, third independent review (P2-R4-01): one bank transfer back to a customer is one
-- bank movement, whatever document or request records it.
--
-- Migration 0041 kept the bank's reference of a transfer back as free text on the refund of a
-- return (refunds.transfer_ref) and on a correction of an invoice (invoice_adjustments.transfer_ref).
-- Nothing tied the two together: the same reference could be written on two refunds, or on a
-- refund and a correction, with different request keys, and each posted its own credit to the
-- bank. One real transfer became two bank outflows in the books.
--
--   bank_refund_transfers   the ONE identity of a transfer back, shared by returns and
--                           corrections: company + bank account + the reference in a normal form.
--                           UNIQUE, so the database itself refuses a second record of the same
--                           transfer, from any code and under any concurrency. Insert and read
--                           only. Each row belongs to exactly one refund or one correction and
--                           carries exactly the amount that document sent back by transfer.
--   app_transfer_ref_key()  the normal form: no spaces or invisible direction marks, Arabic and
--                           Persian digits as Latin digits, letters in upper case. Punctuation
--                           is KEPT (TRX-11 and TRX1-1 stay different): nothing is merged that a
--                           bank would tell apart.
--
-- The company has ONE bank account in the books (1102); there is no table of bank accounts. The
-- account is still part of the identity, so a second account later needs no new rule.
--
-- One transfer that pays several documents back is NOT built: the second document is refused
-- with a clear message. It is a feature of its own (one bank movement with allocations).
--
-- A reference is what a person wrote. It is evidence, not proof that the bank moved the money:
-- matching against a bank statement is a separate production gate.
--
-- History. Rows written by 0041 are registered here when their reference is the first of its
-- kind in the company. A later row that repeats a reference is NOT registered, NOT changed and
-- NOT deleted: it stays visible in bank_refund_reference_conflicts for a person to settle by hand.
-- Additive: no existing row is changed.
CREATE FUNCTION app_transfer_ref_key(ref text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT upper(regexp_replace(
           translate(ref, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
           '[\s ​-‏‪-‮⁠⁦-⁩﻿]+', '', 'g'))
$$;

CREATE TABLE bank_refund_transfers (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id     uuid NOT NULL,
  -- The bank account the money left, as the books know it. One today.
  account_code  text NOT NULL DEFAULT '1102' CHECK (account_code = '1102'),
  -- As the person wrote it, and its normal form (computed here, never sent by the application).
  reference     text NOT NULL,
  reference_key text GENERATED ALWAYS AS (app_transfer_ref_key(reference)) STORED,
  amount        bigint NOT NULL CHECK (amount > 0),
  -- The one document this transfer paid back: the refund of a return, or a correction of an invoice.
  refund_id     uuid,
  adjustment_id uuid,
  -- Who said the transfer was made.
  confirmed_by  uuid NOT NULL REFERENCES users(id),
  -- Registered by this migration from a row written before it.
  from_history  boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id)     REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, refund_id)     REFERENCES refunds (org_id, id),
  FOREIGN KEY (org_id, adjustment_id) REFERENCES invoice_adjustments (org_id, id),
  CHECK (num_nonnulls(refund_id, adjustment_id) = 1),
  CHECK (length(reference_key) >= 3),
  UNIQUE (org_id, account_code, reference_key),
  UNIQUE (org_id, refund_id),
  UNIQUE (org_id, adjustment_id)
);

-- ------------------------------------------------- rows written before this migration --
ALTER TABLE refunds NO FORCE ROW LEVEL SECURITY;
ALTER TABLE return_documents NO FORCE ROW LEVEL SECURITY;
ALTER TABLE return_refund_parts NO FORCE ROW LEVEL SECURITY;
ALTER TABLE invoice_adjustments NO FORCE ROW LEVEL SECURITY;
ALTER TABLE invoice_adjustment_refunds NO FORCE ROW LEVEL SECURITY;

INSERT INTO bank_refund_transfers (org_id, branch_id, reference, amount, refund_id, adjustment_id, confirmed_by, from_history, created_at)
SELECT org_id, branch_id, ref, amount, refund_id, adjustment_id, by, true, at
  FROM (
    SELECT x.*, row_number() OVER (PARTITION BY x.org_id, app_transfer_ref_key(x.ref) ORDER BY x.at, x.id) AS nth
      FROM (
        SELECT f.id, f.org_id, d.branch_id, f.transfer_ref AS ref, f.id AS refund_id, NULL::uuid AS adjustment_id, f.paid_by AS by, f.paid_at AS at,
               (SELECT COALESCE(sum(p.amount), 0) FROM return_refund_parts p WHERE p.refund_id = f.id AND p.back_as = 'transfer') AS amount
          FROM refunds f JOIN return_documents d ON d.id = f.return_id
         WHERE f.transfer_ref IS NOT NULL
        UNION ALL
        SELECT j.id, j.org_id, j.branch_id, j.transfer_ref, NULL::uuid, j.id, j.created_by, j.created_at,
               (SELECT COALESCE(sum(p.amount), 0) FROM invoice_adjustment_refunds p WHERE p.adjustment_id = j.id AND p.back_as = 'transfer')
          FROM invoice_adjustments j
         WHERE j.transfer_ref IS NOT NULL
      ) x
     WHERE x.amount > 0 AND length(app_transfer_ref_key(x.ref)) >= 3
  ) first
 WHERE nth = 1;

ALTER TABLE refunds FORCE ROW LEVEL SECURITY;
ALTER TABLE return_documents FORCE ROW LEVEL SECURITY;
ALTER TABLE return_refund_parts FORCE ROW LEVEL SECURITY;
ALTER TABLE invoice_adjustments FORCE ROW LEVEL SECURITY;
ALTER TABLE invoice_adjustment_refunds FORCE ROW LEVEL SECURITY;

ALTER TABLE bank_refund_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_refund_transfers FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON bank_refund_transfers USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());
GRANT SELECT, INSERT ON bank_refund_transfers TO lafta_app;

-- A row carries exactly what its document sent back by transfer, and only the migration marks history.
CREATE FUNCTION app_bank_refund_transfer_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  sent bigint;
BEGIN
  IF NEW.from_history THEN
    RAISE EXCEPTION 'only a migration registers a transfer from history' USING ERRCODE = '23514';
  END IF;
  IF NEW.refund_id IS NOT NULL THEN
    SELECT COALESCE(sum(p.amount), 0) INTO sent FROM return_refund_parts p WHERE p.refund_id = NEW.refund_id AND p.back_as = 'transfer';
  ELSE
    SELECT COALESCE(sum(p.amount), 0) INTO sent FROM invoice_adjustment_refunds p WHERE p.adjustment_id = NEW.adjustment_id AND p.back_as = 'transfer';
  END IF;
  IF sent <> NEW.amount THEN
    RAISE EXCEPTION 'the transfer recorded is not what its document sent back by transfer' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bank_refund_transfers_guard BEFORE INSERT ON bank_refund_transfers
  FOR EACH ROW EXECUTE FUNCTION app_bank_refund_transfer_guard();

-- The other direction, checked when the transaction commits: no part goes back by transfer
-- without its transfer being registered (so: without a reference no other document holds).
CREATE FUNCTION app_transfer_part_registered() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'return_refund_parts' THEN
    IF NOT EXISTS (SELECT 1 FROM bank_refund_transfers t WHERE t.refund_id = NEW.refund_id) THEN
      RAISE EXCEPTION 'a part that goes back by transfer needs its bank transfer registered' USING ERRCODE = '23514';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM bank_refund_transfers t WHERE t.adjustment_id = NEW.adjustment_id) THEN
    RAISE EXCEPTION 'a part that goes back by transfer needs its bank transfer registered' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER return_refund_parts_transfer_registered AFTER INSERT ON return_refund_parts
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.back_as = 'transfer') EXECUTE FUNCTION app_transfer_part_registered();
CREATE CONSTRAINT TRIGGER invoice_adjustment_refunds_transfer_registered AFTER INSERT ON invoice_adjustment_refunds
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.back_as = 'transfer') EXECUTE FUNCTION app_transfer_part_registered();

-- Documents written before this migration whose reference could not be registered: it repeats
-- one already registered (or is too short to identify a transfer). For a person to settle by
-- hand; nothing here changes them. Read under the same row-level security as the tables.
CREATE VIEW bank_refund_reference_conflicts WITH (security_invoker = true) AS
  SELECT f.org_id, 'refund'::text AS source, f.id AS source_id, f.transfer_ref AS reference, app_transfer_ref_key(f.transfer_ref) AS reference_key, f.paid_at AS recorded_at,
         (SELECT COALESCE(sum(p.amount), 0) FROM return_refund_parts p WHERE p.refund_id = f.id AND p.back_as = 'transfer') AS amount
    FROM refunds f
   WHERE f.transfer_ref IS NOT NULL AND NOT EXISTS (SELECT 1 FROM bank_refund_transfers t WHERE t.refund_id = f.id)
  UNION ALL
  SELECT j.org_id, 'adjustment', j.id, j.transfer_ref, app_transfer_ref_key(j.transfer_ref), j.created_at,
         (SELECT COALESCE(sum(p.amount), 0) FROM invoice_adjustment_refunds p WHERE p.adjustment_id = j.id AND p.back_as = 'transfer')
    FROM invoice_adjustments j
   WHERE j.transfer_ref IS NOT NULL AND NOT EXISTS (SELECT 1 FROM bank_refund_transfers t WHERE t.adjustment_id = j.id);
GRANT SELECT ON bank_refund_reference_conflicts TO lafta_app;
