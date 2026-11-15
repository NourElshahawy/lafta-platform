-- ERP phase 2, review of 8b4d83d: a receipt, a payment and a receipt's reversal are checked at
-- COMMIT against their journal entry and their purchase credit move, and the report of old rows
-- shows every refund whose money back has no parts.
--
-- Migration 0044 checked a reversal's amount and payment rows, but not its journal entry or the
-- purchase credit it takes back: the app role could have written a reversal whose entry credits
-- the wrong account, or a «reversed» credit move of another amount. Each document now has ONE
-- definition of «consistent», a function that returns NULL or the reason it is not
-- (app_reversal_problem, app_receipt_problem, app_payment_problem). The deferred constraint
-- trigger refuses a COMMIT that leaves a reason; the report view lists old rows with a reason. The
-- trigger and the report cannot disagree, because they are the same function.
--
--   receipt reversal  its receipt, of the same company and branch; the whole amount and the whole
--                     credit the receipt kept; every payment row of the receipt marked with it; the
--                     drawer it took the cash from is the receipt's own shift (a cash receipt put
--                     in a till), otherwise none; its own posted entry (source receipt_reversal,
--                     source id = the reversal) that is exactly Dr 1201 (amount − credit) / Dr 2104
--                     (credit) / Cr 1101 for cash, 1102 for card or transfer (amount), and no other
--                     line; and exactly one purchase credit move «reversed» of −credit, for the
--                     receipt's customer, on that entry, when the receipt kept credit, else none.
--   receipt           its allocations plus the credit it kept are its amount; each payment row of it
--                     has its method, its till shift and its entry, on an invoice of its customer;
--                     its entry (source payment, source id = the receipt) is exactly Dr 1101/1102
--                     (amount) / Cr 1201 (allocations) / Cr 2104 (kept); one «kept» move of the
--                     credit, or none.
--   payment (alone)   money with no receipt: its own entry (source payment, source id = the payment),
--                     exactly Dr 1101 (cash) or 1102 (card, transfer) / Cr 1201, its amount; purchase
--                     credit put on an invoice: Dr 2104 / Cr 1201. Credit notes of returns and
--                     corrections are checked with their document (migration 0044).
-- The books have one currency: journal entries carry no currency, and an amount is in piasters.
--
-- The report (money_back_inconsistencies) now also lists, without changing anything: a refund of a
-- customer's return whose parts are not its amount, in ANY method, including an old single-method
-- refund with no parts at all (refund_without_parts); a return or a correction that gave money back
-- with no parts (money_back_untraced); and any receipt, payment or reversal whose problem function
-- names a reason.
CREATE FUNCTION app_entry_total(p_entry uuid, p_side text) RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT COALESCE(sum(CASE WHEN p_side = 'debit' THEN debit ELSE credit END), 0)::bigint FROM journal_lines WHERE entry_id = p_entry
$$;

CREATE FUNCTION app_reversal_problem(p_reversal uuid) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE
  v record;
  r record;
  e record;
  money text;
  moves int;
  move record;
BEGIN
  SELECT * INTO v FROM receipt_reversals WHERE id = p_reversal;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO r FROM receipts WHERE id = v.receipt_id;
  IF NOT FOUND OR r.org_id <> v.org_id OR r.branch_id <> v.branch_id THEN RETURN 'reversal_not_of_its_receipt'; END IF;
  IF v.amount <> r.amount OR v.credit_taken_back <> r.credit_kept THEN RETURN 'reversal_not_the_whole_receipt'; END IF;
  IF EXISTS (SELECT 1 FROM payments y WHERE y.receipt_id = r.id AND y.reversal_id IS DISTINCT FROM v.id) THEN RETURN 'reversal_not_every_payment'; END IF;
  IF v.pos_session_id IS DISTINCT FROM (CASE WHEN r.method = 'cash' THEN r.pos_session_id END) THEN RETURN 'reversal_wrong_drawer'; END IF;
  SELECT * INTO e FROM journal_entries WHERE id = v.journal_entry_id;
  IF NOT FOUND OR e.org_id <> v.org_id OR e.status <> 'posted' OR e.source_type <> 'receipt_reversal' OR e.source_id IS DISTINCT FROM v.id THEN
    RETURN 'reversal_not_its_entry';
  END IF;
  money := CASE WHEN r.method = 'cash' THEN '1101' ELSE '1102' END;
  IF app_entry_side(e.id, '1201', 'debit') <> v.amount - v.credit_taken_back OR app_entry_side(e.id, '2104', 'debit') <> v.credit_taken_back
     OR app_entry_side(e.id, money, 'credit') <> v.amount
     OR app_entry_total(e.id, 'debit') <> v.amount OR app_entry_total(e.id, 'credit') <> v.amount THEN
    RETURN 'reversal_entry_not_its_amounts';
  END IF;
  SELECT count(*) INTO moves FROM customer_credit_moves WHERE reversal_id = v.id;
  IF v.credit_taken_back = 0 THEN
    IF moves <> 0 THEN RETURN 'reversal_credit_move_not_its_credit'; END IF;
  ELSE
    SELECT * INTO move FROM customer_credit_moves WHERE reversal_id = v.id;
    IF moves <> 1 OR move.kind <> 'reversed' OR move.amount <> -v.credit_taken_back OR move.customer_id <> r.customer_id
       OR move.journal_entry_id IS DISTINCT FROM v.journal_entry_id OR move.org_id <> v.org_id THEN
      RETURN 'reversal_credit_move_not_its_credit';
    END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION app_receipt_problem(p_receipt uuid) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE
  r record;
  e record;
  allocated bigint;
  money text;
  moves int;
  move record;
BEGIN
  SELECT * INTO r FROM receipts WHERE id = p_receipt;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT COALESCE(sum(amount), 0) INTO allocated FROM payments WHERE receipt_id = r.id;
  IF allocated + r.credit_kept <> r.amount THEN RETURN 'receipt_not_its_allocations'; END IF;
  IF EXISTS (SELECT 1 FROM payments y JOIN invoices i ON i.id = y.invoice_id WHERE y.receipt_id = r.id
              AND (y.method <> r.method OR y.pos_session_id IS DISTINCT FROM r.pos_session_id OR y.journal_entry_id IS DISTINCT FROM r.journal_entry_id
                   OR y.org_id <> r.org_id OR i.customer_id <> r.customer_id)) THEN
    RETURN 'receipt_payment_not_its_own';
  END IF;
  SELECT * INTO e FROM journal_entries WHERE id = r.journal_entry_id;
  IF NOT FOUND OR e.org_id <> r.org_id OR e.status <> 'posted' OR e.source_type <> 'payment' OR e.source_id IS DISTINCT FROM r.id THEN
    RETURN 'receipt_not_its_entry';
  END IF;
  money := CASE WHEN r.method = 'cash' THEN '1101' ELSE '1102' END;
  IF app_entry_side(e.id, money, 'debit') <> r.amount OR app_entry_side(e.id, '1201', 'credit') <> allocated OR app_entry_side(e.id, '2104', 'credit') <> r.credit_kept
     OR app_entry_total(e.id, 'debit') <> r.amount OR app_entry_total(e.id, 'credit') <> r.amount THEN
    RETURN 'receipt_entry_not_its_amounts';
  END IF;
  SELECT count(*) INTO moves FROM customer_credit_moves WHERE receipt_id = r.id;
  IF r.credit_kept = 0 THEN
    IF moves <> 0 THEN RETURN 'receipt_credit_move_not_its_credit'; END IF;
  ELSE
    SELECT * INTO move FROM customer_credit_moves WHERE receipt_id = r.id;
    IF moves <> 1 OR move.kind <> 'kept' OR move.amount <> r.credit_kept OR move.customer_id <> r.customer_id OR move.journal_entry_id IS DISTINCT FROM r.journal_entry_id THEN
      RETURN 'receipt_credit_move_not_its_credit';
    END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION app_payment_problem(p_payment uuid) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE
  y record;
  e record;
  money text;
BEGIN
  SELECT * INTO y FROM payments WHERE id = p_payment;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF y.receipt_id IS NOT NULL THEN RETURN app_receipt_problem(y.receipt_id); END IF;
  IF y.method NOT IN ('cash', 'card', 'transfer', 'customer_credit') THEN RETURN NULL; END IF; -- credit notes: checked with their document (0044)
  SELECT * INTO e FROM journal_entries WHERE id = y.journal_entry_id;
  IF NOT FOUND OR e.org_id <> y.org_id OR e.status <> 'posted' OR e.source_type <> 'payment' OR e.source_id IS DISTINCT FROM y.id THEN
    RETURN 'payment_not_its_entry';
  END IF;
  money := CASE y.method WHEN 'cash' THEN '1101' WHEN 'customer_credit' THEN '2104' ELSE '1102' END;
  IF app_entry_side(e.id, money, 'debit') <> y.amount OR app_entry_side(e.id, '1201', 'credit') <> y.amount
     OR app_entry_total(e.id, 'debit') <> y.amount OR app_entry_total(e.id, 'credit') <> y.amount THEN
    RETURN 'payment_entry_not_its_amount';
  END IF;
  RETURN NULL;
END $$;

-- The reversal check of 0044 becomes the full one (its callers are unchanged).
CREATE OR REPLACE FUNCTION app_check_reversal(p_reversal uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  why text := app_reversal_problem(p_reversal);
BEGIN
  IF why IS NOT NULL THEN
    RAISE EXCEPTION 'the receipt reversal is not consistent: %', why USING ERRCODE = '23514';
  END IF;
END $$;

CREATE FUNCTION app_check_receipt(p_receipt uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  why text := app_receipt_problem(p_receipt);
BEGIN
  IF why IS NOT NULL THEN
    RAISE EXCEPTION 'the receipt is not consistent: %', why USING ERRCODE = '23514';
  END IF;
END $$;

CREATE FUNCTION app_check_payment(p_payment uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  why text := app_payment_problem(p_payment);
BEGIN
  IF why IS NOT NULL THEN
    RAISE EXCEPTION 'the payment is not consistent: %', why USING ERRCODE = '23514';
  END IF;
END $$;

-- The dispatch of 0044, with receipts, payments and every purchase credit move of a receipt or a reversal.
CREATE OR REPLACE FUNCTION app_money_back_dispatch(tbl text, x jsonb) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF tbl = 'return_refund_parts' THEN
    PERFORM app_check_refund((x->>'refund_id')::uuid); PERFORM app_check_return((x->>'return_id')::uuid);
  ELSIF tbl = 'invoice_adjustment_refunds' THEN
    PERFORM app_check_adjustment((x->>'adjustment_id')::uuid);
  ELSIF tbl = 'bank_refund_transfers' THEN
    PERFORM app_check_refund((x->>'refund_id')::uuid); PERFORM app_check_adjustment((x->>'adjustment_id')::uuid);
  ELSIF tbl = 'refunds' THEN
    PERFORM app_check_refund((x->>'id')::uuid); PERFORM app_check_return((x->>'return_id')::uuid);
  ELSIF tbl = 'return_documents' THEN
    PERFORM app_check_return((x->>'id')::uuid);
  ELSIF tbl = 'invoice_adjustments' THEN
    PERFORM app_check_adjustment((x->>'id')::uuid);
  ELSIF tbl = 'customer_credit_moves' THEN
    PERFORM app_check_return((x->>'return_id')::uuid); PERFORM app_check_adjustment((x->>'adjustment_id')::uuid);
    IF x->>'receipt_id' IS NOT NULL THEN PERFORM app_check_receipt((x->>'receipt_id')::uuid); END IF;
    IF x->>'reversal_id' IS NOT NULL THEN PERFORM app_check_reversal((x->>'reversal_id')::uuid); END IF;
  ELSIF tbl = 'payments' THEN
    PERFORM app_check_invoice_paid((x->>'invoice_id')::uuid);
    PERFORM app_check_payment((x->>'id')::uuid);
    IF x->>'reversal_id' IS NOT NULL THEN PERFORM app_check_reversal((x->>'reversal_id')::uuid); END IF;
  ELSIF tbl = 'invoices' THEN
    PERFORM app_check_invoice_paid((x->>'id')::uuid);
  ELSIF tbl = 'receipt_reversals' THEN
    PERFORM app_check_reversal((x->>'id')::uuid);
  ELSIF tbl = 'receipts' THEN
    PERFORM app_check_receipt((x->>'id')::uuid);
  END IF;
END $$;

DROP TRIGGER customer_credit_moves_consistent ON customer_credit_moves;
CREATE CONSTRAINT TRIGGER customer_credit_moves_consistent AFTER INSERT ON customer_credit_moves
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.return_id IS NOT NULL OR NEW.adjustment_id IS NOT NULL OR NEW.receipt_id IS NOT NULL OR NEW.reversal_id IS NOT NULL)
  EXECUTE FUNCTION app_money_back_trigger();
CREATE CONSTRAINT TRIGGER receipts_consistent AFTER INSERT ON receipts
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_money_back_trigger();

-- ------------------------------------------------------------------------ the report of old rows --
CREATE OR REPLACE VIEW money_back_inconsistencies WITH (security_invoker = true) AS
  -- a customer's refund whose parts are not its amount, in any method: an old single-method refund has none at all
  SELECT f.org_id, 'refund'::text AS source, f.id AS source_id, f.amount AS amount,
         (SELECT COALESCE(sum(p.amount), 0) FROM return_refund_parts p WHERE p.refund_id = f.id) AS parts,
         CASE WHEN EXISTS (SELECT 1 FROM return_refund_parts p WHERE p.refund_id = f.id) THEN 'refund_not_its_parts' ELSE 'refund_without_parts' END::text AS reason
    FROM refunds f JOIN return_documents d ON d.id = f.return_id
   WHERE d.kind <> 'supplier' AND f.amount <> (SELECT COALESCE(sum(p.amount), 0) FROM return_refund_parts p WHERE p.refund_id = f.id)
  UNION ALL
  -- a customer's return whose money back (paid or kept as credit) is not its parts
  SELECT d.org_id, 'return', d.id, d.refunded + d.credited,
         (SELECT COALESCE(sum(p.amount), 0) FROM return_refund_parts p WHERE p.return_id = d.id),
         CASE WHEN EXISTS (SELECT 1 FROM return_refund_parts p WHERE p.return_id = d.id) THEN 'return_not_its_parts' ELSE 'money_back_untraced' END
    FROM return_documents d
   WHERE d.kind <> 'supplier' AND d.refunded + d.credited <> (SELECT COALESCE(sum(p.amount), 0) FROM return_refund_parts p WHERE p.return_id = d.id)
  UNION ALL
  -- a correction whose money back is not its parts
  SELECT j.org_id, 'adjustment', j.id, j.total - j.settled,
         (SELECT COALESCE(sum(p.amount), 0) FROM invoice_adjustment_refunds p WHERE p.adjustment_id = j.id),
         CASE WHEN EXISTS (SELECT 1 FROM invoice_adjustment_refunds p WHERE p.adjustment_id = j.id) THEN 'correction_not_its_parts' ELSE 'money_back_untraced' END
    FROM invoice_adjustments j
   WHERE j.total - j.settled <> (SELECT COALESCE(sum(p.amount), 0) FROM invoice_adjustment_refunds p WHERE p.adjustment_id = j.id)
  UNION ALL
  SELECT i.org_id, 'invoice', i.id, i.paid,
         (SELECT COALESCE(sum(y.amount), 0) FROM payments y WHERE y.invoice_id = i.id AND y.reversal_id IS NULL), 'invoice_paid_not_its_payments'
    FROM invoices i
   WHERE i.paid <> (SELECT COALESCE(sum(y.amount), 0) FROM payments y WHERE y.invoice_id = i.id AND y.reversal_id IS NULL)
  UNION ALL
  SELECT y.org_id, 'payment', y.id, y.amount,
         (SELECT COALESCE(sum(f.amount), 0) FROM return_refund_parts f WHERE f.payment_id = y.id) + (SELECT COALESCE(sum(f.amount), 0) FROM invoice_adjustment_refunds f WHERE f.payment_id = y.id),
         'reversed_after_money_given_back'
    FROM payments y
   WHERE y.reversal_id IS NOT NULL
     AND (EXISTS (SELECT 1 FROM return_refund_parts f WHERE f.payment_id = y.id) OR EXISTS (SELECT 1 FROM invoice_adjustment_refunds f WHERE f.payment_id = y.id))
  UNION ALL
  SELECT v.org_id, 'reversal', v.id, v.amount, NULL::bigint, app_reversal_problem(v.id) FROM receipt_reversals v WHERE app_reversal_problem(v.id) IS NOT NULL
  UNION ALL
  SELECT r.org_id, 'receipt', r.id, r.amount, NULL::bigint, app_receipt_problem(r.id) FROM receipts r WHERE app_receipt_problem(r.id) IS NOT NULL
  UNION ALL
  SELECT y.org_id, 'payment', y.id, y.amount, NULL::bigint, app_payment_problem(y.id) FROM payments y
   WHERE y.receipt_id IS NULL AND y.method IN ('cash', 'card', 'transfer', 'customer_credit') AND app_payment_problem(y.id) IS NOT NULL;
