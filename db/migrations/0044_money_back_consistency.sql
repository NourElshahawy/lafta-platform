-- ERP phase 2, review of e43cdb3: what a money document says is what its parts, its journal entry
-- and the payment rows say, at every COMMIT, whoever writes; and a receipt is reversed only when
-- nothing was given or owed back because of it.
--
-- HIGH. The reversal of a receipt decided whether money had been owed back «after» the receipt by
-- comparing times (posted_at > received_at). Those times are when each TRANSACTION STARTED, not when
-- it committed or what it used: a return whose posting started before the receipt and committed
-- after it, then refunded in cash out of that receipt's money, looked older than the receipt, and
-- the receipt was reversed: the drawer paid out the receipt a second time and the customer owed it
-- again. Timing is not a financial relationship. The service now checks the relationships
-- themselves (collections/reversal.ts), and the database refuses the same here, under the lock of
-- the payment row that both sides take:
--   - a payment row any part of a refund or a correction was given back from is never reversed;
--   - a payment row of an invoice on which a return or a correction OWES money back (total >
--     settled) is never reversed: that money is owed because the invoice was paid.
--
-- MEDIUM. 0043 compared a transfer with its transfer parts only. A cash part added straight by the
-- app role to a refund of 200 made its parts 300. Now, at COMMIT (deferred constraint triggers), for
-- every refund, return and correction a change touches:
--   refund (customer)  amount = sum of its parts; its journal entry is exactly Dr 2103 amount /
--                      Cr 1101 cash parts / Cr 1102 transfer parts / Cr 2104 credit parts; a
--                      transfer part has its registered transfer, of the same amount;
--   return (customer)  refunded = parts paid back as money; credited = parts kept or returned as
--                      purchase credit = the purchase credit moves of the return; settled +
--                      refunded + credited <= total;
--   correction         total − settled = sum of its parts; its entry credits 1101, 1102 and 2104
--                      by exactly those parts and 1201 by settled; its purchase credit move = its
--                      credit parts; a transfer part has its registered transfer;
--   invoice            paid = the sum of its payment rows that are not reversed, 0 <= paid <= total;
--   receipt reversal   its amount is its receipt's, and every payment row of the receipt carries it.
-- Payment rows are immutable apart from setting journal_entry_id and reversal_id once, and are
-- never deleted. Parts lock the collection they come from (FOR NO KEY UPDATE), so two writers of the
-- same collection, or a part and a reversal, wait for each other instead of both passing.
--
-- None of this is a guarantee against a superuser or the table owner switching triggers off.
-- Rows written before this migration are not re-checked or changed: the checks fire on what a
-- transaction writes. The read-only report at the end lists old rows that would fail them.

-- --------------------------------------------------------------- payment rows (HIGH, neighbours) --
CREATE OR REPLACE FUNCTION app_payment_reversal_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'a payment row is never deleted: a wrong receipt is reversed' USING ERRCODE = '23514';
  END IF;
  IF (NEW.org_id, NEW.branch_id, NEW.invoice_id, NEW.amount, NEW.method, NEW.receipt_id, NEW.pos_session_id, NEW.created_by)
     IS DISTINCT FROM (OLD.org_id, OLD.branch_id, OLD.invoice_id, OLD.amount, OLD.method, OLD.receipt_id, OLD.pos_session_id, OLD.created_by)
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key OR NEW.request_hash IS DISTINCT FROM OLD.request_hash THEN
    RAISE EXCEPTION 'a payment row is never rewritten' USING ERRCODE = '23514';
  END IF;
  -- Its time only by a role other than the application's (the demo seeder, as the table owner, dates
  -- a made-up history in the past; scripts/seed-demo.ts). It decides an order, never an amount.
  IF NEW.received_at IS DISTINCT FROM OLD.received_at AND current_user = 'lafta_app' THEN
    RAISE EXCEPTION 'a payment row is never rewritten' USING ERRCODE = '23514';
  END IF;
  IF OLD.journal_entry_id IS NOT NULL AND NEW.journal_entry_id IS DISTINCT FROM OLD.journal_entry_id THEN
    RAISE EXCEPTION 'a payment row keeps its journal entry' USING ERRCODE = '23514';
  END IF;
  IF OLD.reversal_id IS NOT NULL AND NEW.reversal_id IS DISTINCT FROM OLD.reversal_id THEN
    RAISE EXCEPTION 'a reversed payment row stays reversed' USING ERRCODE = '23514';
  END IF;
  IF NEW.reversal_id IS NOT NULL AND OLD.reversal_id IS NULL THEN
    IF NOT EXISTS (SELECT 1 FROM receipt_reversals v WHERE v.id = NEW.reversal_id AND v.receipt_id = NEW.receipt_id) THEN
      RAISE EXCEPTION 'a payment row is reversed only by the reversal of its own receipt' USING ERRCODE = '23514';
    END IF;
    -- The relationships, not the times. (This row is locked by this UPDATE: a part being written from it waits, or is seen.)
    IF EXISTS (SELECT 1 FROM return_refund_parts f WHERE f.payment_id = NEW.id)
       OR EXISTS (SELECT 1 FROM invoice_adjustment_refunds f WHERE f.payment_id = NEW.id) THEN
      RAISE EXCEPTION 'money of this payment was already given back; it cannot be reversed' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM return_documents d JOIN invoices i ON i.id = NEW.invoice_id
                WHERE d.kind <> 'supplier' AND d.status = 'posted' AND d.total > d.settled
                  AND (d.invoice_id = i.id OR (i.pos_sale_id IS NOT NULL AND d.pos_sale_id = i.pos_sale_id)))
       OR EXISTS (SELECT 1 FROM invoice_adjustments j WHERE j.invoice_id = NEW.invoice_id AND j.total > j.settled) THEN
      RAISE EXCEPTION 'money is owed back to the customer on this invoice; its payments cannot be reversed' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER payments_reversal_guard ON payments;
CREATE TRIGGER payments_reversal_guard BEFORE UPDATE OR DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION app_payment_reversal_guard();

-- ------------------------------------------------- parts lock the collection they come from --
CREATE OR REPLACE FUNCTION app_adjustment_refund_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p record;
  given bigint;
BEGIN
  -- Locked: a reversal of this row, or another part from it, waits for this transaction.
  SELECT y.invoice_id, y.method, y.amount, y.reversal_id, y.pos_session_id INTO p FROM payments y WHERE y.id = NEW.payment_id FOR NO KEY UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM invoice_adjustments j WHERE j.id = NEW.adjustment_id AND j.invoice_id = p.invoice_id) THEN
    RAISE EXCEPTION 'a correction gives money back only from a payment of its own invoice' USING ERRCODE = '23514';
  END IF;
  IF p.reversal_id IS NOT NULL THEN
    RAISE EXCEPTION 'a reversed payment row has nothing to give back' USING ERRCODE = '23514';
  END IF;
  IF p.method IS DISTINCT FROM NEW.method THEN
    RAISE EXCEPTION 'the part says a way of paying that is not its payment''s' USING ERRCODE = '23514';
  END IF;
  SELECT COALESCE((SELECT sum(f.amount) FROM invoice_adjustment_refunds f WHERE f.payment_id = NEW.payment_id), 0)
       + COALESCE((SELECT sum(f.amount) FROM return_refund_parts f WHERE f.payment_id = NEW.payment_id), 0) INTO given;
  IF given + NEW.amount > p.amount THEN
    RAISE EXCEPTION 'more would go back than this payment brought in' USING ERRCODE = '23514';
  END IF;
  IF NEW.back_as = 'cash' AND NOT EXISTS (
       SELECT 1 FROM pos_sessions was JOIN pos_sessions now ON now.register_id = was.register_id
        WHERE was.id = p.pos_session_id AND now.id = NEW.pos_session_id) THEN
    RAISE EXCEPTION 'cash goes back from the till it was put in' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION app_return_refund_part_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  d record;
  p record;
  s record;
  cap bigint;
  given bigint;
  came_in uuid;
BEGIN
  -- The return first (FOR KEY SHARE, as its foreign key would), then the collection: the order the
  -- refund service takes them in (return, then invoice, then payment), so the two never deadlock.
  SELECT r.kind, r.status, r.pos_sale_id, r.invoice_id INTO d FROM return_documents r WHERE r.id = NEW.return_id FOR KEY SHARE;
  IF NOT FOUND OR d.kind = 'supplier' OR d.status <> 'posted' THEN
    RAISE EXCEPTION 'money goes back only on a posted return of a customer' USING ERRCODE = '23514';
  END IF;
  IF NEW.refund_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM refunds f WHERE f.id = NEW.refund_id AND f.return_id = NEW.return_id) THEN
    RAISE EXCEPTION 'the part belongs to a refund of another return' USING ERRCODE = '23514';
  END IF;
  IF NEW.payment_id IS NOT NULL THEN
    -- Locked: a reversal of this row, or another part from it, waits for this transaction.
    SELECT y.invoice_id, y.method, y.amount, y.reversal_id, y.pos_session_id INTO p FROM payments y WHERE y.id = NEW.payment_id FOR NO KEY UPDATE;
    IF NOT FOUND OR d.invoice_id IS NULL OR p.invoice_id <> d.invoice_id THEN
      RAISE EXCEPTION 'a return gives money back only from a payment of its own sale' USING ERRCODE = '23514';
    END IF;
    IF p.reversal_id IS NOT NULL THEN
      RAISE EXCEPTION 'a reversed payment row has nothing to give back' USING ERRCODE = '23514';
    END IF;
    IF p.method IS DISTINCT FROM NEW.method THEN
      RAISE EXCEPTION 'the part says a way of paying that is not its payment''s' USING ERRCODE = '23514';
    END IF;
    cap := p.amount;
    came_in := p.pos_session_id;
    SELECT COALESCE((SELECT sum(f.amount) FROM return_refund_parts f WHERE f.payment_id = NEW.payment_id), 0)
         + COALESCE((SELECT sum(f.amount) FROM invoice_adjustment_refunds f WHERE f.payment_id = NEW.payment_id), 0) INTO given;
  ELSE
    -- Locked: another part from this sale waits for this transaction.
    SELECT x.method, x.total, x.credit_applied, x.session_id INTO s FROM pos_sales x WHERE x.id = NEW.pos_sale_id FOR NO KEY UPDATE;
    IF NOT FOUND OR d.pos_sale_id IS DISTINCT FROM NEW.pos_sale_id OR s.method = 'credit' THEN
      RAISE EXCEPTION 'a return gives money back only from its own sale, when that sale was paid at the till' USING ERRCODE = '23514';
    END IF;
    IF NEW.method = 'customer_credit' THEN
      cap := s.credit_applied;
      came_in := NULL;
    ELSIF NEW.method = s.method THEN
      cap := s.total - s.credit_applied;
      came_in := s.session_id;
    ELSE
      RAISE EXCEPTION 'the part says a way of paying that is not its sale''s' USING ERRCODE = '23514';
    END IF;
    SELECT COALESCE(sum(f.amount), 0) INTO given FROM return_refund_parts f WHERE f.pos_sale_id = NEW.pos_sale_id AND f.method = NEW.method;
  END IF;
  IF given + NEW.amount > cap THEN
    RAISE EXCEPTION 'more would go back than this collection brought in' USING ERRCODE = '23514';
  END IF;
  IF NEW.back_as = 'cash' AND NOT EXISTS (
       SELECT 1 FROM pos_sessions was JOIN pos_sessions now ON now.register_id = was.register_id
        WHERE was.id = came_in AND now.id = NEW.pos_session_id) THEN
    RAISE EXCEPTION 'cash goes back from the till it was put in' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

-- ------------------------------------------------------------------- the documents at COMMIT --
CREATE FUNCTION app_entry_side(p_entry uuid, p_code text, p_side text) RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT COALESCE(sum(CASE WHEN p_side = 'debit' THEN l.debit ELSE l.credit END), 0)::bigint
    FROM journal_lines l JOIN accounts a ON a.id = l.account_id WHERE l.entry_id = p_entry AND a.code = p_code
$$;

CREATE FUNCTION app_check_refund(p_refund uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  f record;
  k text;
  total_parts bigint; cash bigint; bank bigint; credit bigint;
  n int; registered bigint;
  e record;
BEGIN
  SELECT * INTO f FROM refunds WHERE id = p_refund;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT kind INTO k FROM return_documents WHERE id = f.return_id;
  SELECT COALESCE(sum(amount), 0), COALESCE(sum(amount) FILTER (WHERE back_as = 'cash'), 0),
         COALESCE(sum(amount) FILTER (WHERE back_as = 'transfer'), 0), COALESCE(sum(amount) FILTER (WHERE back_as = 'customer_credit'), 0)
    INTO total_parts, cash, bank, credit FROM return_refund_parts WHERE refund_id = p_refund;
  SELECT count(*), COALESCE(sum(amount), 0) INTO n, registered FROM bank_refund_transfers WHERE refund_id = p_refund;
  IF k = 'supplier' THEN
    -- Money a supplier paid back: one method, no customer parts.
    IF total_parts > 0 OR n > 0 OR f.method = 'original' THEN
      RAISE EXCEPTION 'a supplier''s refund is received by one method and has no customer parts' USING ERRCODE = '23514';
    END IF;
    RETURN;
  END IF;
  IF f.method <> 'original' THEN
    RAISE EXCEPTION 'a customer''s refund goes back the way the money was collected (method original)' USING ERRCODE = '23514';
  END IF;
  IF total_parts <> f.amount THEN
    RAISE EXCEPTION 'refund amount (%) is not the sum of its parts (%)', f.amount, total_parts USING ERRCODE = '23514';
  END IF;
  IF (n = 0 AND bank > 0) OR (n > 0 AND registered <> bank) THEN
    RAISE EXCEPTION 'the bank transfer recorded (%) is not the sum of the parts that went back by transfer (%)', registered, bank USING ERRCODE = '23514';
  END IF;
  SELECT id, status, source_type, source_id INTO e FROM journal_entries WHERE id = f.journal_entry_id;
  IF NOT FOUND OR e.status <> 'posted' OR e.source_type <> 'refund' OR e.source_id IS DISTINCT FROM f.id THEN
    RAISE EXCEPTION 'a customer''s refund carries its own posted journal entry' USING ERRCODE = '23514';
  END IF;
  IF app_entry_side(e.id, '2103', 'debit') <> f.amount OR app_entry_side(e.id, '1101', 'credit') <> cash
     OR app_entry_side(e.id, '1102', 'credit') <> bank OR app_entry_side(e.id, '2104', 'credit') <> credit
     OR (SELECT COALESCE(sum(debit), 0) FROM journal_lines WHERE entry_id = e.id) <> f.amount THEN
    RAISE EXCEPTION 'the journal entry of the refund is not its parts (Dr 2103 % / Cr 1101 % / Cr 1102 % / Cr 2104 %)', f.amount, cash, bank, credit USING ERRCODE = '23514';
  END IF;
END $$;

CREATE FUNCTION app_check_return(p_return uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  d record;
  money_parts bigint; credit_parts bigint; moves bigint;
BEGIN
  SELECT kind, total, settled, refunded, credited INTO d FROM return_documents WHERE id = p_return;
  IF NOT FOUND OR d.kind = 'supplier' THEN RETURN; END IF;
  SELECT COALESCE(sum(amount) FILTER (WHERE back_as IN ('cash', 'transfer')), 0), COALESCE(sum(amount) FILTER (WHERE back_as = 'customer_credit'), 0)
    INTO money_parts, credit_parts FROM return_refund_parts WHERE return_id = p_return;
  SELECT COALESCE(sum(amount), 0) INTO moves FROM customer_credit_moves WHERE return_id = p_return;
  IF d.refunded <> money_parts OR d.credited <> credit_parts OR moves <> credit_parts THEN
    RAISE EXCEPTION 'the return says refunded % and credited %, its parts say % and % (purchase credit moves %)', d.refunded, d.credited, money_parts, credit_parts, moves USING ERRCODE = '23514';
  END IF;
  IF d.settled + d.refunded + d.credited > d.total THEN
    RAISE EXCEPTION 'a return settles and gives back more than it is worth' USING ERRCODE = '23514';
  END IF;
END $$;

CREATE FUNCTION app_check_adjustment(p_adjustment uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  j record;
  total_parts bigint; cash bigint; bank bigint; credit bigint;
  n int; registered bigint; moves bigint;
BEGIN
  SELECT * INTO j FROM invoice_adjustments WHERE id = p_adjustment;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT COALESCE(sum(amount), 0), COALESCE(sum(amount) FILTER (WHERE back_as = 'cash'), 0),
         COALESCE(sum(amount) FILTER (WHERE back_as = 'transfer'), 0), COALESCE(sum(amount) FILTER (WHERE back_as = 'customer_credit'), 0)
    INTO total_parts, cash, bank, credit FROM invoice_adjustment_refunds WHERE adjustment_id = p_adjustment;
  IF total_parts <> j.total - j.settled THEN
    RAISE EXCEPTION 'the correction gives back % but its parts are %', j.total - j.settled, total_parts USING ERRCODE = '23514';
  END IF;
  SELECT count(*), COALESCE(sum(amount), 0) INTO n, registered FROM bank_refund_transfers WHERE adjustment_id = p_adjustment;
  IF (n = 0 AND bank > 0) OR (n > 0 AND registered <> bank) THEN
    RAISE EXCEPTION 'the bank transfer recorded (%) is not the sum of the parts that went back by transfer (%)', registered, bank USING ERRCODE = '23514';
  END IF;
  SELECT COALESCE(sum(amount), 0) INTO moves FROM customer_credit_moves WHERE adjustment_id = p_adjustment;
  IF moves <> credit THEN
    RAISE EXCEPTION 'the purchase credit of the correction (%) is not its credit parts (%)', moves, credit USING ERRCODE = '23514';
  END IF;
  IF app_entry_side(j.journal_entry_id, '1101', 'credit') <> cash OR app_entry_side(j.journal_entry_id, '1102', 'credit') <> bank
     OR app_entry_side(j.journal_entry_id, '2104', 'credit') <> credit OR app_entry_side(j.journal_entry_id, '1201', 'credit') <> j.settled
     OR app_entry_side(j.journal_entry_id, '1101', 'debit') + app_entry_side(j.journal_entry_id, '1102', 'debit') + app_entry_side(j.journal_entry_id, '2104', 'debit') <> 0 THEN
    RAISE EXCEPTION 'the journal entry of the correction is not its parts' USING ERRCODE = '23514';
  END IF;
END $$;

CREATE FUNCTION app_check_invoice_paid(p_invoice uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  i record;
  rows bigint;
BEGIN
  SELECT paid, total INTO i FROM invoices WHERE id = p_invoice;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT COALESCE(sum(amount), 0) INTO rows FROM payments WHERE invoice_id = p_invoice AND reversal_id IS NULL;
  IF i.paid <> rows OR i.paid < 0 OR i.paid > i.total THEN
    RAISE EXCEPTION 'the invoice says paid % but its payment rows say %', i.paid, rows USING ERRCODE = '23514';
  END IF;
END $$;

CREATE FUNCTION app_check_reversal(p_reversal uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  rv record;
BEGIN
  SELECT x.amount, x.credit_taken_back, x.receipt_id, r.amount AS receipt_amount, r.credit_kept INTO rv
    FROM receipt_reversals x JOIN receipts r ON r.id = x.receipt_id WHERE x.id = p_reversal;
  IF NOT FOUND THEN RETURN; END IF;
  IF rv.amount <> rv.receipt_amount OR rv.credit_taken_back <> rv.credit_kept
     OR EXISTS (SELECT 1 FROM payments y WHERE y.receipt_id = rv.receipt_id AND y.reversal_id IS DISTINCT FROM p_reversal) THEN
    RAISE EXCEPTION 'a reversal undoes its whole receipt: every payment row of it, and its amount' USING ERRCODE = '23514';
  END IF;
END $$;

-- Which documents a written row belongs to; each is checked whole.
CREATE FUNCTION app_money_back_dispatch(tbl text, x jsonb) RETURNS void LANGUAGE plpgsql AS $$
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
  ELSIF tbl = 'payments' THEN
    PERFORM app_check_invoice_paid((x->>'invoice_id')::uuid);
    IF x->>'reversal_id' IS NOT NULL THEN PERFORM app_check_reversal((x->>'reversal_id')::uuid); END IF;
  ELSIF tbl = 'invoices' THEN
    PERFORM app_check_invoice_paid((x->>'id')::uuid);
  ELSIF tbl = 'receipt_reversals' THEN
    PERFORM app_check_reversal((x->>'id')::uuid);
  END IF;
END $$;

-- Deferred to COMMIT: the order rows are written in inside a transaction gives no false refusal.
CREATE FUNCTION app_money_back_trigger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'DELETE' THEN PERFORM app_money_back_dispatch(TG_TABLE_NAME, to_jsonb(NEW)); END IF;
  IF TG_OP <> 'INSERT' THEN PERFORM app_money_back_dispatch(TG_TABLE_NAME, to_jsonb(OLD)); END IF;
  RETURN NULL;
END $$;

DROP TRIGGER return_refund_parts_transfer_balanced ON return_refund_parts;
DROP TRIGGER invoice_adjustment_refunds_transfer_balanced ON invoice_adjustment_refunds;
DROP TRIGGER bank_refund_transfers_balanced ON bank_refund_transfers;
DROP FUNCTION app_transfer_balance_trigger();
DROP FUNCTION app_transfer_balanced(uuid, uuid);

CREATE CONSTRAINT TRIGGER return_refund_parts_consistent AFTER INSERT OR UPDATE OR DELETE ON return_refund_parts
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_money_back_trigger();
CREATE CONSTRAINT TRIGGER invoice_adjustment_refunds_consistent AFTER INSERT OR UPDATE OR DELETE ON invoice_adjustment_refunds
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_money_back_trigger();
CREATE CONSTRAINT TRIGGER bank_refund_transfers_consistent AFTER INSERT OR UPDATE OR DELETE ON bank_refund_transfers
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_money_back_trigger();
CREATE CONSTRAINT TRIGGER refunds_consistent AFTER INSERT OR UPDATE ON refunds
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_money_back_trigger();
CREATE CONSTRAINT TRIGGER return_documents_consistent AFTER UPDATE OF settled, refunded, credited, total ON return_documents
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_money_back_trigger();
CREATE CONSTRAINT TRIGGER invoice_adjustments_consistent AFTER INSERT ON invoice_adjustments
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_money_back_trigger();
CREATE CONSTRAINT TRIGGER customer_credit_moves_consistent AFTER INSERT ON customer_credit_moves
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.return_id IS NOT NULL OR NEW.adjustment_id IS NOT NULL) EXECUTE FUNCTION app_money_back_trigger();
CREATE CONSTRAINT TRIGGER payments_consistent AFTER INSERT OR UPDATE ON payments
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_money_back_trigger();
CREATE CONSTRAINT TRIGGER invoices_paid_consistent AFTER INSERT OR UPDATE OF paid, total ON invoices
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_money_back_trigger();
CREATE CONSTRAINT TRIGGER receipt_reversals_consistent AFTER INSERT ON receipt_reversals
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_money_back_trigger();

-- ------------------------------------------------------------ old rows that would fail today --
-- Read-only, for a person; nothing here changes them. Same row-level security as the tables.
CREATE VIEW money_back_inconsistencies WITH (security_invoker = true) AS
  SELECT f.org_id, 'refund'::text AS source, f.id AS source_id, f.amount AS amount,
         (SELECT COALESCE(sum(p.amount), 0) FROM return_refund_parts p WHERE p.refund_id = f.id) AS parts, 'refund_not_its_parts'::text AS reason
    FROM refunds f JOIN return_documents d ON d.id = f.return_id
   WHERE d.kind <> 'supplier' AND f.method = 'original' AND f.amount <> (SELECT COALESCE(sum(p.amount), 0) FROM return_refund_parts p WHERE p.refund_id = f.id)
  UNION ALL
  SELECT d.org_id, 'return', d.id, d.refunded + d.credited,
         (SELECT COALESCE(sum(p.amount), 0) FROM return_refund_parts p WHERE p.return_id = d.id), 'return_not_its_parts'
    FROM return_documents d
   WHERE d.kind <> 'supplier' AND EXISTS (SELECT 1 FROM return_refund_parts p WHERE p.return_id = d.id)
     AND d.refunded + d.credited <> (SELECT COALESCE(sum(p.amount), 0) FROM return_refund_parts p WHERE p.return_id = d.id)
  UNION ALL
  SELECT j.org_id, 'adjustment', j.id, j.total - j.settled,
         (SELECT COALESCE(sum(p.amount), 0) FROM invoice_adjustment_refunds p WHERE p.adjustment_id = j.id), 'correction_not_its_parts'
    FROM invoice_adjustments j
   WHERE EXISTS (SELECT 1 FROM invoice_adjustment_refunds p WHERE p.adjustment_id = j.id)
     AND j.total - j.settled <> (SELECT COALESCE(sum(p.amount), 0) FROM invoice_adjustment_refunds p WHERE p.adjustment_id = j.id)
  UNION ALL
  SELECT i.org_id, 'invoice', i.id, i.paid,
         (SELECT COALESCE(sum(y.amount), 0) FROM payments y WHERE y.invoice_id = i.id AND y.reversal_id IS NULL), 'invoice_paid_not_its_payments'
    FROM invoices i
   WHERE i.paid <> (SELECT COALESCE(sum(y.amount), 0) FROM payments y WHERE y.invoice_id = i.id AND y.reversal_id IS NULL)
  UNION ALL
  -- a receipt reversed although money of it had been given back (what the review of e43cdb3 found)
  SELECT y.org_id, 'payment', y.id, y.amount,
         (SELECT COALESCE(sum(f.amount), 0) FROM return_refund_parts f WHERE f.payment_id = y.id) + (SELECT COALESCE(sum(f.amount), 0) FROM invoice_adjustment_refunds f WHERE f.payment_id = y.id),
         'reversed_after_money_given_back'
    FROM payments y
   WHERE y.reversal_id IS NOT NULL
     AND (EXISTS (SELECT 1 FROM return_refund_parts f WHERE f.payment_id = y.id) OR EXISTS (SELECT 1 FROM invoice_adjustment_refunds f WHERE f.payment_id = y.id));
GRANT SELECT ON money_back_inconsistencies TO lafta_app;
