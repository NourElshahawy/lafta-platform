-- ERP phase 2, review of 9587a77 (R5-01, R5-02): a bank reference is accepted only when it cannot
-- hide anything, and a transfer back always equals the parts that went back by it.
--
-- R5-01. Migration 0042 compared references after removing spaces and SOME invisible marks. A soft
-- hyphen (U+00AD), a non-breaking hyphen (U+2011) and other format characters were kept, so
-- «BANK-011» and «BANK-<U+00AD>011», which look the same on screen, were two references and the
-- bank paid twice in the books. Removing more characters one by one is not safe: a character
-- dropped silently may be part of a real reference. So:
--
--   app_transfer_ref_problem(ref)   the ONE acceptance rule, used by the service (it asks the
--                                   database) and by a CHECK on bank_refund_transfers. Accepted:
--                                   Latin letters, digits (Latin, Arabic-Indic, Persian), the
--                                   ordinary space and - / _ . : # ; at least 3 letters or digits;
--                                   at most 100 characters. Anything else (hidden, format or
--                                   control characters, unusual spaces, look-alike dashes, other
--                                   scripts) is REFUSED with a message, never dropped.
--                                   Returns NULL when accepted, else 'empty', 'short', 'long' or 'chars'.
--   app_transfer_ref_match_key(ref) the comparison key. For an accepted reference it is exactly the
--                                   0042 key (spaces out, Arabic and Persian digits as Latin, upper
--                                   case; punctuation KEPT, so TRX-11 and TRX1-1 stay different).
--                                   For text written before this rule it also folds what could
--                                   hide a duplicate (NFKC, format and control characters, every
--                                   kind of space, look-alike dashes), so a hidden duplicate in
--                                   the history is FOUND, not trusted.
--   bank_refund_transfers.match_key filled by the database on insert (the application cannot set
--                                   it), UNIQUE per company and bank account.
--
-- R5-02. 0042 checked a transfer's amount once, when its row was inserted, and at commit only that
-- a transfer part HAD a transfer. A part added after the transfer (inserted straight by the app
-- role) committed with parts 300 against a transfer of 200. Now, for every refund and correction a
-- change touches, at COMMIT (deferred, so the order of rows inside the transaction does not matter):
--   a transfer recorded  ⇒ its amount = the sum of the parts that went back by transfer;
--   no transfer recorded ⇒ no part went back by transfer.
-- It fires on INSERT, UPDATE and DELETE of the parts and of the transfer. The three tables are
-- insert-only for the application (no UPDATE or DELETE grant) and refuse UPDATE for any role that
-- is not allowed to switch triggers off. No guarantee is claimed against a superuser.
--
-- History. Nothing written before is changed except the new comparison column. A row whose key
-- repeats an earlier one keeps match_key EMPTY (outside the UNIQUE) and is listed for a person in
-- bank_refund_reference_conflicts, with rows whose text breaks the new rule and transfers whose
-- amount is not their parts. No entry, amount, reference or bank figure is touched.
CREATE FUNCTION app_transfer_ref_problem(ref text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN ref IS NULL OR btrim(ref, ' ') = '' THEN 'empty'
    WHEN length(ref) > 100 THEN 'long'
    WHEN ref !~ '^[A-Za-z0-9٠-٩۰-۹ /._:#-]+$' THEN 'chars'
    WHEN length(regexp_replace(ref, '[^A-Za-z0-9٠-٩۰-۹]', '', 'g')) < 3 THEN 'short'
  END
$$;

CREATE FUNCTION app_transfer_ref_match_key(ref text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT upper(translate(
           regexp_replace(
             regexp_replace(normalize(ref, NFKC),
               -- format and control characters: soft hyphen, zero-width, direction marks and isolates,
               -- word joiners, variation selectors, byte order mark, Arabic number signs, tags
               '[\u0001-\u001F\u007F-\u009F­͏؀-؅؜۝܏࣢ᅟᅠ឴឵᠋-᠏​-‏‪-‮⁠-⁯ㅤ︀-️﻿ﾠ￰-￻\U000E0000-\U000E0FFF]',
               '', 'g'),
             -- every kind of space (NFKC has already made most of them U+0020)
             '[    ]', '', 'g'),
           '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹‐‑‒–—―−﹘﹣',
           '01234567890123456789---------'))
$$;

-- ------------------------------------------------------------------ the comparison column --
ALTER TABLE bank_refund_transfers NO FORCE ROW LEVEL SECURITY;
ALTER TABLE bank_refund_transfers ADD COLUMN match_key text;
-- The first row of each key (by time) takes it; a later row with the same key stays empty and is listed for review.
UPDATE bank_refund_transfers t SET match_key = x.k
  FROM (SELECT id, app_transfer_ref_match_key(reference) AS k,
               row_number() OVER (PARTITION BY org_id, account_code, app_transfer_ref_match_key(reference) ORDER BY created_at, id) AS nth
          FROM bank_refund_transfers) x
 WHERE x.id = t.id AND x.nth = 1;
ALTER TABLE bank_refund_transfers FORCE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX bank_refund_transfers_match_key ON bank_refund_transfers (org_id, account_code, match_key);
-- New rows only: rows written before this migration keep their text and are reported, not rejected.
ALTER TABLE bank_refund_transfers ADD CONSTRAINT bank_refund_transfers_reference_accepted CHECK (app_transfer_ref_problem(reference) IS NULL) NOT VALID;

-- On insert: only a migration marks history, and the database computes the comparison key itself.
-- (The amount is no longer checked here, at insert, but at commit: see below.)
CREATE OR REPLACE FUNCTION app_bank_refund_transfer_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.from_history THEN
    RAISE EXCEPTION 'only a migration registers a transfer from history' USING ERRCODE = '23514';
  END IF;
  NEW.match_key := app_transfer_ref_match_key(NEW.reference);
  RETURN NEW;
END $$;

-- ----------------------------------------------------------- a transfer = its transfer parts --
DROP TRIGGER return_refund_parts_transfer_registered ON return_refund_parts;
DROP TRIGGER invoice_adjustment_refunds_transfer_registered ON invoice_adjustment_refunds;
DROP FUNCTION app_transfer_part_registered();

CREATE FUNCTION app_transfer_balanced(p_refund uuid, p_adjustment uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  n int;
  recorded bigint;
  sent bigint;
BEGIN
  IF p_refund IS NOT NULL THEN
    SELECT count(*), COALESCE(sum(amount), 0) INTO n, recorded FROM bank_refund_transfers WHERE refund_id = p_refund;
    SELECT COALESCE(sum(amount), 0) INTO sent FROM return_refund_parts WHERE refund_id = p_refund AND back_as = 'transfer';
  ELSIF p_adjustment IS NOT NULL THEN
    SELECT count(*), COALESCE(sum(amount), 0) INTO n, recorded FROM bank_refund_transfers WHERE adjustment_id = p_adjustment;
    SELECT COALESCE(sum(amount), 0) INTO sent FROM invoice_adjustment_refunds WHERE adjustment_id = p_adjustment AND back_as = 'transfer';
  ELSE
    RETURN;
  END IF;
  IF n = 0 AND sent > 0 THEN
    RAISE EXCEPTION 'a part that goes back by transfer needs its bank transfer registered' USING ERRCODE = '23514';
  END IF;
  IF n > 0 AND recorded <> sent THEN
    RAISE EXCEPTION 'the bank transfer recorded (%) is not the sum of the parts that went back by it (%)', recorded, sent USING ERRCODE = '23514';
  END IF;
END $$;

CREATE FUNCTION app_transfer_balance_trigger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'return_refund_parts' THEN
    IF TG_OP <> 'DELETE' THEN PERFORM app_transfer_balanced(NEW.refund_id, NULL); END IF;
    IF TG_OP <> 'INSERT' THEN PERFORM app_transfer_balanced(OLD.refund_id, NULL); END IF;
  ELSIF TG_TABLE_NAME = 'invoice_adjustment_refunds' THEN
    IF TG_OP <> 'DELETE' THEN PERFORM app_transfer_balanced(NULL, NEW.adjustment_id); END IF;
    IF TG_OP <> 'INSERT' THEN PERFORM app_transfer_balanced(NULL, OLD.adjustment_id); END IF;
  ELSE
    IF TG_OP <> 'DELETE' THEN PERFORM app_transfer_balanced(NEW.refund_id, NEW.adjustment_id); END IF;
    IF TG_OP <> 'INSERT' THEN PERFORM app_transfer_balanced(OLD.refund_id, OLD.adjustment_id); END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER return_refund_parts_transfer_balanced AFTER INSERT OR UPDATE OR DELETE ON return_refund_parts
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_transfer_balance_trigger();
CREATE CONSTRAINT TRIGGER invoice_adjustment_refunds_transfer_balanced AFTER INSERT OR UPDATE OR DELETE ON invoice_adjustment_refunds
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_transfer_balance_trigger();
CREATE CONSTRAINT TRIGGER bank_refund_transfers_balanced AFTER INSERT OR UPDATE OR DELETE ON bank_refund_transfers
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_transfer_balance_trigger();

-- Insert-only: a written part or transfer is never rewritten (the application has no UPDATE grant
-- on them either; this also stops the table owner by mistake).
CREATE FUNCTION app_insert_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is insert-only: a recorded money movement is never rewritten', TG_TABLE_NAME USING ERRCODE = '23514';
END $$;
CREATE TRIGGER bank_refund_transfers_insert_only BEFORE UPDATE ON bank_refund_transfers FOR EACH ROW EXECUTE FUNCTION app_insert_only();
CREATE TRIGGER return_refund_parts_insert_only BEFORE UPDATE ON return_refund_parts FOR EACH ROW EXECUTE FUNCTION app_insert_only();
CREATE TRIGGER invoice_adjustment_refunds_insert_only BEFORE UPDATE ON invoice_adjustment_refunds FOR EACH ROW EXECUTE FUNCTION app_insert_only();

-- --------------------------------------------------------------- what a person must look at --
-- Rows that need a person, each with why. Nothing here changes them. Same row-level security as the tables.
CREATE OR REPLACE VIEW bank_refund_reference_conflicts WITH (security_invoker = true) AS
  SELECT f.org_id, 'refund'::text AS source, f.id AS source_id, f.transfer_ref AS reference, app_transfer_ref_key(f.transfer_ref) AS reference_key, f.paid_at AS recorded_at,
         (SELECT COALESCE(sum(p.amount), 0) FROM return_refund_parts p WHERE p.refund_id = f.id AND p.back_as = 'transfer') AS amount,
         'not_registered'::text AS reason
    FROM refunds f
   WHERE f.transfer_ref IS NOT NULL AND NOT EXISTS (SELECT 1 FROM bank_refund_transfers t WHERE t.refund_id = f.id)
  UNION ALL
  SELECT j.org_id, 'adjustment', j.id, j.transfer_ref, app_transfer_ref_key(j.transfer_ref), j.created_at,
         (SELECT COALESCE(sum(p.amount), 0) FROM invoice_adjustment_refunds p WHERE p.adjustment_id = j.id AND p.back_as = 'transfer'),
         'not_registered'
    FROM invoice_adjustments j
   WHERE j.transfer_ref IS NOT NULL AND NOT EXISTS (SELECT 1 FROM bank_refund_transfers t WHERE t.adjustment_id = j.id)
  UNION ALL
  -- registered before this migration, and the same reference as an earlier one once hidden characters are seen through
  SELECT t.org_id, CASE WHEN t.refund_id IS NOT NULL THEN 'refund' ELSE 'adjustment' END, COALESCE(t.refund_id, t.adjustment_id), t.reference, t.reference_key, t.created_at, t.amount,
         'same_as_earlier'
    FROM bank_refund_transfers t WHERE t.match_key IS NULL
  UNION ALL
  -- registered before this migration with characters the rule now refuses (kept as written)
  SELECT t.org_id, CASE WHEN t.refund_id IS NOT NULL THEN 'refund' ELSE 'adjustment' END, COALESCE(t.refund_id, t.adjustment_id), t.reference, t.reference_key, t.created_at, t.amount,
         'characters_not_accepted'
    FROM bank_refund_transfers t WHERE t.match_key IS NOT NULL AND app_transfer_ref_problem(t.reference) IS NOT NULL
  UNION ALL
  -- a transfer whose amount is not the sum of its transfer parts
  SELECT t.org_id, CASE WHEN t.refund_id IS NOT NULL THEN 'refund' ELSE 'adjustment' END, COALESCE(t.refund_id, t.adjustment_id), t.reference, t.reference_key, t.created_at, t.amount,
         'amount_not_parts'
    FROM bank_refund_transfers t
   WHERE t.amount <> COALESCE((SELECT sum(p.amount) FROM return_refund_parts p WHERE p.refund_id = t.refund_id AND p.back_as = 'transfer'), 0)
                   + COALESCE((SELECT sum(p.amount) FROM invoice_adjustment_refunds p WHERE p.adjustment_id = t.adjustment_id AND p.back_as = 'transfer'), 0);
