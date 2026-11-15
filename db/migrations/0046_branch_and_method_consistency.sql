-- ERP phase 2, final acceptance review of 16dca54: a receipt's branch is checked at COMMIT, and the
-- report of old rows compares HOW money went back, not only how much.
--
-- 1. Branch. The service refuses a receipt over invoices of two branches (receipt_one_branch), but
--    the commit check of migration 0045 did not compare branches: the app role could write a
--    receipt of branch A whose payment row pays an invoice of branch B, or posts its entry in B.
--    Now, at COMMIT:
--      receipt   every payment row of it is of the receipt's branch, on an invoice of that
--                branch; its till shift is a till of that branch; its entry is posted in it.
--      payment   (any kind) is of its invoice's branch; money with no receipt has its entry
--                posted in that branch.
--      reversal  its entry is posted in its branch (0045 already made it its receipt's branch).
--
-- 2. Method. Migrations 0044 and 0045 checked refunds, returns and corrections at COMMIT by
--    method, but the report compared only TOTALS: an old refund recorded as 100 cash whose one part
--    of 100 went back as purchase credit, or a return that says 100 refunded while its part was
--    100 of credit, was not listed. Refunds, returns and corrections now have ONE definition of
--    «consistent» each, as receipts, payments and reversals got in 0045 (app_refund_problem,
--    app_return_problem, app_adjustment_problem). The deferred commit checks and the report both
--    call it, so they cannot disagree. Every reason they can name:
--      refund      supplier_refund_has_customer_parts, refund_without_parts, refund_not_its_parts
--                  (the total), refund_method_not_its_parts (a single-method refund whose parts
--                  went back another way), refund_method_not_original, refund_parts_other_branch,
--                  refund_transfer_not_its_parts, refund_not_its_entry, refund_entry_other_branch,
--                  refund_entry_not_its_parts (Dr 2103 / Cr 1101 cash / Cr 1102 transfer /
--                  Cr 2104 credit, per way).
--      return      money_back_untraced (no parts at all), return_not_its_parts (refunded vs the
--                  cash and transfer parts, credited vs the credit parts: per way, not the total),
--                  return_credit_moves_not_its_parts, return_more_than_its_worth.
--      correction  money_back_untraced, correction_not_its_parts, correction_parts_other_branch,
--                  correction_transfer_not_its_parts, correction_credit_not_its_parts,
--                  correction_entry_not_its_parts, correction_entry_other_branch.
--
-- Nothing is changed in existing rows: the checks run when a row is written, the report reads.

-- ------------------------------------------------------------------------------------- receipts --
CREATE OR REPLACE FUNCTION app_receipt_problem(p_receipt uuid) RETURNS text LANGUAGE plpgsql STABLE AS $$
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
  -- one branch: each payment row and the invoice it pays (an invoice not visible here is not of it)
  IF EXISTS (SELECT 1 FROM payments y WHERE y.receipt_id = r.id
              AND (y.branch_id <> r.branch_id
                   OR NOT EXISTS (SELECT 1 FROM invoices i WHERE i.id = y.invoice_id AND i.org_id = r.org_id AND i.branch_id = r.branch_id))) THEN
    RETURN 'receipt_payment_other_branch';
  END IF;
  IF r.pos_session_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM pos_sessions s JOIN pos_registers g ON g.id = s.register_id WHERE s.id = r.pos_session_id AND g.branch_id = r.branch_id) THEN
    RETURN 'receipt_drawer_other_branch';
  END IF;
  SELECT * INTO e FROM journal_entries WHERE id = r.journal_entry_id;
  IF NOT FOUND OR e.org_id <> r.org_id OR e.status <> 'posted' OR e.source_type <> 'payment' OR e.source_id IS DISTINCT FROM r.id THEN
    RETURN 'receipt_not_its_entry';
  END IF;
  IF e.branch_id IS DISTINCT FROM r.branch_id THEN RETURN 'receipt_entry_other_branch'; END IF;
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

-- ------------------------------------------------------------------------------------- payments --
CREATE OR REPLACE FUNCTION app_payment_problem(p_payment uuid) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE
  y record;
  e record;
  money text;
BEGIN
  SELECT * INTO y FROM payments WHERE id = p_payment;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF y.receipt_id IS NOT NULL THEN RETURN app_receipt_problem(y.receipt_id); END IF;
  -- any kind of payment row (money, purchase credit, a credit note) is of its invoice's branch
  IF NOT EXISTS (SELECT 1 FROM invoices i WHERE i.id = y.invoice_id AND i.org_id = y.org_id AND i.branch_id = y.branch_id) THEN
    RETURN 'payment_other_branch';
  END IF;
  IF y.method NOT IN ('cash', 'card', 'transfer', 'customer_credit') THEN RETURN NULL; END IF; -- credit notes: checked with their document (0044)
  SELECT * INTO e FROM journal_entries WHERE id = y.journal_entry_id;
  IF NOT FOUND OR e.org_id <> y.org_id OR e.status <> 'posted' OR e.source_type <> 'payment' OR e.source_id IS DISTINCT FROM y.id THEN
    RETURN 'payment_not_its_entry';
  END IF;
  IF e.branch_id IS DISTINCT FROM y.branch_id THEN RETURN 'payment_entry_other_branch'; END IF;
  money := CASE y.method WHEN 'cash' THEN '1101' WHEN 'customer_credit' THEN '2104' ELSE '1102' END;
  IF app_entry_side(e.id, money, 'debit') <> y.amount OR app_entry_side(e.id, '1201', 'credit') <> y.amount
     OR app_entry_total(e.id, 'debit') <> y.amount OR app_entry_total(e.id, 'credit') <> y.amount THEN
    RETURN 'payment_entry_not_its_amount';
  END IF;
  RETURN NULL;
END $$;

-- ------------------------------------------------------------------------------------ reversals --
CREATE OR REPLACE FUNCTION app_reversal_problem(p_reversal uuid) RETURNS text LANGUAGE plpgsql STABLE AS $$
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
  IF e.branch_id IS DISTINCT FROM v.branch_id THEN RETURN 'reversal_entry_other_branch'; END IF;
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

-- -------------------------------------------------------------------------------------- refunds --
CREATE FUNCTION app_refund_problem(p_refund uuid) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE
  f record;
  d record;
  e record;
  total_parts bigint; cash bigint; bank bigint; credit bigint;
  n int; registered bigint;
BEGIN
  SELECT * INTO f FROM refunds WHERE id = p_refund;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT kind, branch_id INTO d FROM return_documents WHERE id = f.return_id;
  SELECT COALESCE(sum(amount), 0), COALESCE(sum(amount) FILTER (WHERE back_as = 'cash'), 0),
         COALESCE(sum(amount) FILTER (WHERE back_as = 'transfer'), 0), COALESCE(sum(amount) FILTER (WHERE back_as = 'customer_credit'), 0)
    INTO total_parts, cash, bank, credit FROM return_refund_parts WHERE refund_id = p_refund;
  SELECT count(*), COALESCE(sum(amount), 0) INTO n, registered FROM bank_refund_transfers WHERE refund_id = p_refund;
  IF d.kind = 'supplier' THEN
    -- money a supplier paid back: one method, no customer parts
    IF total_parts > 0 OR n > 0 OR f.method = 'original' THEN RETURN 'supplier_refund_has_customer_parts'; END IF;
    RETURN NULL;
  END IF;
  IF total_parts = 0 THEN RETURN 'refund_without_parts'; END IF;
  IF total_parts <> f.amount THEN RETURN 'refund_not_its_parts'; END IF;
  IF f.method <> 'original' THEN
    -- an old single-method refund: its parts must have gone back that very way
    IF EXISTS (SELECT 1 FROM return_refund_parts p WHERE p.refund_id = f.id AND p.back_as <> f.method) THEN RETURN 'refund_method_not_its_parts'; END IF;
    RETURN 'refund_method_not_original';
  END IF;
  IF EXISTS (SELECT 1 FROM return_refund_parts p WHERE p.refund_id = f.id AND p.branch_id <> d.branch_id) THEN RETURN 'refund_parts_other_branch'; END IF;
  IF (n = 0 AND bank > 0) OR (n > 0 AND registered <> bank) THEN RETURN 'refund_transfer_not_its_parts'; END IF;
  SELECT * INTO e FROM journal_entries WHERE id = f.journal_entry_id;
  IF NOT FOUND OR e.org_id <> f.org_id OR e.status <> 'posted' OR e.source_type <> 'refund' OR e.source_id IS DISTINCT FROM f.id THEN
    RETURN 'refund_not_its_entry';
  END IF;
  IF e.branch_id IS DISTINCT FROM d.branch_id THEN RETURN 'refund_entry_other_branch'; END IF;
  IF app_entry_side(e.id, '2103', 'debit') <> f.amount OR app_entry_side(e.id, '1101', 'credit') <> cash
     OR app_entry_side(e.id, '1102', 'credit') <> bank OR app_entry_side(e.id, '2104', 'credit') <> credit
     OR app_entry_total(e.id, 'debit') <> f.amount THEN
    RETURN 'refund_entry_not_its_parts';
  END IF;
  RETURN NULL;
END $$;

-- -------------------------------------------------------------------------------------- returns --
CREATE FUNCTION app_return_problem(p_return uuid) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE
  d record;
  n int; money_parts bigint; credit_parts bigint; moves bigint;
BEGIN
  SELECT kind, total, settled, refunded, credited INTO d FROM return_documents WHERE id = p_return;
  IF NOT FOUND OR d.kind = 'supplier' THEN RETURN NULL; END IF;
  SELECT count(*), COALESCE(sum(amount) FILTER (WHERE back_as IN ('cash', 'transfer')), 0), COALESCE(sum(amount) FILTER (WHERE back_as = 'customer_credit'), 0)
    INTO n, money_parts, credit_parts FROM return_refund_parts WHERE return_id = p_return;
  SELECT COALESCE(sum(amount), 0) INTO moves FROM customer_credit_moves WHERE return_id = p_return;
  IF n = 0 AND d.refunded + d.credited > 0 THEN RETURN 'money_back_untraced'; END IF;
  -- per way, not the total: money paid back against the cash and transfer parts, credit against the credit parts
  IF d.refunded <> money_parts OR d.credited <> credit_parts THEN RETURN 'return_not_its_parts'; END IF;
  IF moves <> credit_parts THEN RETURN 'return_credit_moves_not_its_parts'; END IF;
  IF d.settled + d.refunded + d.credited > d.total THEN RETURN 'return_more_than_its_worth'; END IF;
  RETURN NULL;
END $$;

-- ---------------------------------------------------------------------------------- corrections --
CREATE FUNCTION app_adjustment_problem(p_adjustment uuid) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE
  j record;
  e record;
  n_parts int; total_parts bigint; cash bigint; bank bigint; credit bigint;
  n int; registered bigint; moves bigint;
BEGIN
  SELECT * INTO j FROM invoice_adjustments WHERE id = p_adjustment;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT count(*), COALESCE(sum(amount), 0), COALESCE(sum(amount) FILTER (WHERE back_as = 'cash'), 0),
         COALESCE(sum(amount) FILTER (WHERE back_as = 'transfer'), 0), COALESCE(sum(amount) FILTER (WHERE back_as = 'customer_credit'), 0)
    INTO n_parts, total_parts, cash, bank, credit FROM invoice_adjustment_refunds WHERE adjustment_id = p_adjustment;
  IF n_parts = 0 AND j.total - j.settled > 0 THEN RETURN 'money_back_untraced'; END IF;
  IF total_parts <> j.total - j.settled THEN RETURN 'correction_not_its_parts'; END IF;
  IF EXISTS (SELECT 1 FROM invoice_adjustment_refunds p WHERE p.adjustment_id = j.id AND p.branch_id <> j.branch_id) THEN RETURN 'correction_parts_other_branch'; END IF;
  SELECT count(*), COALESCE(sum(amount), 0) INTO n, registered FROM bank_refund_transfers WHERE adjustment_id = p_adjustment;
  IF (n = 0 AND bank > 0) OR (n > 0 AND registered <> bank) THEN RETURN 'correction_transfer_not_its_parts'; END IF;
  SELECT COALESCE(sum(amount), 0) INTO moves FROM customer_credit_moves WHERE adjustment_id = p_adjustment;
  IF moves <> credit THEN RETURN 'correction_credit_not_its_parts'; END IF;
  IF app_entry_side(j.journal_entry_id, '1101', 'credit') <> cash OR app_entry_side(j.journal_entry_id, '1102', 'credit') <> bank
     OR app_entry_side(j.journal_entry_id, '2104', 'credit') <> credit OR app_entry_side(j.journal_entry_id, '1201', 'credit') <> j.settled
     OR app_entry_side(j.journal_entry_id, '1101', 'debit') + app_entry_side(j.journal_entry_id, '1102', 'debit') + app_entry_side(j.journal_entry_id, '2104', 'debit') <> 0 THEN
    RETURN 'correction_entry_not_its_parts';
  END IF;
  SELECT * INTO e FROM journal_entries WHERE id = j.journal_entry_id;
  IF e.branch_id IS DISTINCT FROM j.branch_id THEN RETURN 'correction_entry_other_branch'; END IF;
  RETURN NULL;
END $$;

-- The commit checks of 0044, now the problem functions (the same rules, plus the per-way and branch ones).
CREATE OR REPLACE FUNCTION app_check_refund(p_refund uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  why text := app_refund_problem(p_refund);
BEGIN
  IF why IS NOT NULL THEN
    RAISE EXCEPTION 'the refund is not consistent: %', why USING ERRCODE = '23514';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION app_check_return(p_return uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  why text := app_return_problem(p_return);
BEGIN
  IF why IS NOT NULL THEN
    RAISE EXCEPTION 'the return is not consistent: %', why USING ERRCODE = '23514';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION app_check_adjustment(p_adjustment uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  why text := app_adjustment_problem(p_adjustment);
BEGIN
  IF why IS NOT NULL THEN
    RAISE EXCEPTION 'the correction is not consistent: %', why USING ERRCODE = '23514';
  END IF;
END $$;

-- ------------------------------------------------------------------------ the report of old rows --
-- Every row is a document whose problem function names a reason: the same functions as the checks.
CREATE OR REPLACE VIEW money_back_inconsistencies WITH (security_invoker = true) AS
  SELECT f.org_id, 'refund'::text AS source, f.id AS source_id, f.amount AS amount,
         (SELECT COALESCE(sum(p.amount), 0) FROM return_refund_parts p WHERE p.refund_id = f.id) AS parts,
         app_refund_problem(f.id) AS reason
    FROM refunds f WHERE app_refund_problem(f.id) IS NOT NULL
  UNION ALL
  SELECT d.org_id, 'return', d.id, d.refunded + d.credited,
         (SELECT COALESCE(sum(p.amount), 0) FROM return_refund_parts p WHERE p.return_id = d.id), app_return_problem(d.id)
    FROM return_documents d WHERE app_return_problem(d.id) IS NOT NULL
  UNION ALL
  SELECT j.org_id, 'adjustment', j.id, j.total - j.settled,
         (SELECT COALESCE(sum(p.amount), 0) FROM invoice_adjustment_refunds p WHERE p.adjustment_id = j.id), app_adjustment_problem(j.id)
    FROM invoice_adjustments j WHERE app_adjustment_problem(j.id) IS NOT NULL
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
   WHERE y.receipt_id IS NULL AND app_payment_problem(y.id) IS NOT NULL;
