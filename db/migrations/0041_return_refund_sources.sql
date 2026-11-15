-- ERP phase 2, after the third report: the refund of a RETURN follows the same rule as a
-- correction of an invoice (migration 0040). Money owed back to a customer leaves the place it
-- came into.
--
-- Until now whoever paid a return's refund picked cash, card or transfer whatever way the sale
-- had been paid: a sale collected by card could be paid back out of a cash drawer filled by other
-- sales, and a «transfer» was recorded with nobody saying it was made. From here on the amount is
-- broken down by what was really collected for that sale, newest first, and each part goes back
-- the way it came in (one rule and one piece of code for returns and corrections,
-- src/modules/billing/money-back.ts):
--
--   cash put in a till      from the drawer of that same till (its open shift);
--   transfer                by transfer, which a person makes at the bank and confirms, with the
--                           bank's reference written down. The platform moves no money;
--   purchase credit         as purchase credit;
--   card                    NOT from here: a card refund goes through the card provider, which
--                           the platform does not do. The refund is refused whole;
--   cash taken outside a till   NOT from a drawer (a safe outside tills is not built). Refused.
--
-- The one other form is the customer's own choice to keep the amount as purchase credit, with
-- their agreement recorded.
--
--   return_refund_parts   one row per collection a refund (or a purchase credit the customer
--                         chose) is taken from: insert and read only. What was collected is either
--                         a payment row of the sale's invoice, or, for a sale paid in full at the
--                         till, the sale itself (its cash or card, and purchase credit used on it).
--   refunds.method        + 'original' (given back the way it came; the parts say how). Supplier
--                         returns (money received, not paid) keep a single method.
--   refunds.transfer_ref, invoice_adjustments.transfer_ref   the bank's reference of a transfer
--                         back, as written by the person who made it.
--
-- Refund rows written before this migration keep their value and have no parts; a further refund
-- on such a sale is refused and goes to the accountant.
--
-- Additive, except: one UNIQUE on customer_credit_moves is dropped (a return can now have the
-- customer's own purchase credit going back AND an amount they chose to keep). No row is changed.
ALTER TABLE refunds ADD CONSTRAINT refunds_org_id_id_key UNIQUE (org_id, id);
ALTER TABLE refunds DROP CONSTRAINT refunds_method_check;
ALTER TABLE refunds ADD CONSTRAINT refunds_method_check CHECK (method IN ('cash', 'card', 'transfer', 'original'));
ALTER TABLE refunds ADD COLUMN transfer_ref text;
ALTER TABLE invoice_adjustments ADD COLUMN transfer_ref text;

CREATE TABLE return_refund_parts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id      uuid NOT NULL,
  return_id      uuid NOT NULL,
  -- The refund this part belongs to. Empty: the customer chose to keep it as purchase credit.
  refund_id      uuid,
  -- What it is given back from: a payment row of the sale's invoice, or the sale itself.
  payment_id     uuid,
  pos_sale_id    uuid,
  -- How that money came in (checked by the trigger).
  method         text NOT NULL CHECK (method IN ('cash', 'card', 'transfer', 'customer_credit')),
  -- How this part went back.
  back_as        text NOT NULL CHECK (back_as IN ('cash', 'transfer', 'customer_credit')),
  amount         bigint NOT NULL CHECK (amount > 0),
  -- Cash: the open shift whose drawer it left.
  pos_session_id uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id)      REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, return_id)      REFERENCES return_documents (org_id, id),
  FOREIGN KEY (org_id, refund_id)      REFERENCES refunds (org_id, id),
  FOREIGN KEY (org_id, payment_id)     REFERENCES payments (org_id, id),
  FOREIGN KEY (org_id, pos_sale_id)    REFERENCES pos_sales (org_id, id),
  FOREIGN KEY (org_id, pos_session_id) REFERENCES pos_sessions (org_id, id),
  CHECK (num_nonnulls(payment_id, pos_sale_id) = 1),
  -- The way it came, or kept as the customer's purchase credit. Never one kind of money as another.
  CHECK (back_as = method OR back_as = 'customer_credit'),
  CHECK ((back_as = 'cash') = (pos_session_id IS NOT NULL)),
  -- Money has a refund row; purchase credit the customer chose has none.
  CHECK (refund_id IS NOT NULL OR back_as = 'customer_credit')
);
CREATE INDEX return_refund_parts_return_idx  ON return_refund_parts (org_id, return_id);
CREATE INDEX return_refund_parts_payment_idx ON return_refund_parts (org_id, payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX return_refund_parts_sale_idx    ON return_refund_parts (org_id, pos_sale_id) WHERE pos_sale_id IS NOT NULL;
CREATE INDEX return_refund_parts_session_idx ON return_refund_parts (org_id, pos_session_id) WHERE pos_session_id IS NOT NULL;

ALTER TABLE return_refund_parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE return_refund_parts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON return_refund_parts USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());
GRANT SELECT, INSERT ON return_refund_parts TO lafta_app;

CREATE FUNCTION app_return_refund_part_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  d record;
  p record;
  s record;
  cap bigint;
  given bigint;
  came_in uuid;
BEGIN
  SELECT r.kind, r.status, r.pos_sale_id, r.invoice_id INTO d FROM return_documents r WHERE r.id = NEW.return_id;
  IF NOT FOUND OR d.kind = 'supplier' OR d.status <> 'posted' THEN
    RAISE EXCEPTION 'money goes back only on a posted return of a customer' USING ERRCODE = '23514';
  END IF;
  IF NEW.refund_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM refunds f WHERE f.id = NEW.refund_id AND f.return_id = NEW.return_id) THEN
    RAISE EXCEPTION 'the part belongs to a refund of another return' USING ERRCODE = '23514';
  END IF;
  IF NEW.payment_id IS NOT NULL THEN
    SELECT y.invoice_id, y.method, y.amount, y.reversal_id, y.pos_session_id INTO p FROM payments y WHERE y.id = NEW.payment_id;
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
    SELECT x.method, x.total, x.credit_applied, x.session_id INTO s FROM pos_sales x WHERE x.id = NEW.pos_sale_id;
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
  -- Cash leaves the till it was put in: a shift of the same register as the shift it came into.
  IF NEW.back_as = 'cash' AND NOT EXISTS (
       SELECT 1 FROM pos_sessions was JOIN pos_sessions now ON now.register_id = was.register_id
        WHERE was.id = came_in AND now.id = NEW.pos_session_id) THEN
    RAISE EXCEPTION 'cash goes back from the till it was put in' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER return_refund_parts_guard BEFORE INSERT ON return_refund_parts
  FOR EACH ROW EXECUTE FUNCTION app_return_refund_part_guard();

-- The same payment row cannot be given back twice over between a correction and a return.
CREATE OR REPLACE FUNCTION app_adjustment_refund_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p record;
  given bigint;
BEGIN
  SELECT y.invoice_id, y.method, y.amount, y.reversal_id, y.pos_session_id INTO p FROM payments y WHERE y.id = NEW.payment_id;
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

-- A return can carry the customer's own purchase credit going back (no new agreement: it was
-- theirs) and, separately, money they chose to keep as credit (agreement recorded; held by the
-- service, which writes the consent on that row). So: more than one row per return, and the
-- consent is no longer demanded of every 'returned' row.
ALTER TABLE customer_credit_moves DROP CONSTRAINT customer_credit_moves_org_id_return_id_key;
CREATE INDEX customer_credit_moves_return_idx ON customer_credit_moves (org_id, return_id) WHERE return_id IS NOT NULL;
ALTER TABLE customer_credit_moves DROP CONSTRAINT customer_credit_moves_source;
ALTER TABLE customer_credit_moves ADD CONSTRAINT customer_credit_moves_source CHECK (
     (kind = 'kept'     AND amount > 0 AND num_nonnulls(receipt_id, pos_sale_id, return_id, reversal_id, adjustment_id) = 1 AND receipt_id IS NOT NULL)
  OR (kind = 'applied'  AND amount < 0 AND num_nonnulls(receipt_id, pos_sale_id, return_id, reversal_id, adjustment_id) = 1 AND pos_sale_id IS NOT NULL)
  OR (kind = 'returned' AND amount > 0 AND num_nonnulls(receipt_id, pos_sale_id, return_id, reversal_id, adjustment_id) = 1 AND return_id IS NOT NULL)
  OR (kind = 'reversed' AND amount < 0 AND num_nonnulls(receipt_id, pos_sale_id, return_id, reversal_id, adjustment_id) = 1 AND reversal_id IS NOT NULL)
  OR (kind = 'adjusted' AND amount > 0 AND num_nonnulls(receipt_id, pos_sale_id, return_id, reversal_id, adjustment_id) = 1 AND adjustment_id IS NOT NULL));
