-- ERP phase 2, second review (P2-R3-01): money a correction gives back leaves the place it came into.
--
-- Migration 0038 let the person choose how money already paid on a corrected invoice goes back
-- (cash, transfer or purchase credit) whatever way it had been collected. A collection by card
-- could so be paid back out of a cash drawer filled by other sales, with the card money still in
-- the bank. From here on what goes back is broken down by the invoice's own payment rows, newest
-- first, and each part goes back the way that row came in:
--
--   cash put in a till      from the drawer of that same till (its open shift);
--   transfer                by transfer, which the person makes at the bank and confirms;
--   purchase credit         as purchase credit;
--   card                    NOT from here: a card refund goes through the card provider, which
--                           the platform does not do. The correction is refused whole;
--   cash taken outside a till   NOT from a drawer (a safe outside tills is not built). Refused.
--
-- The one other form is the customer's own choice to keep the amount as purchase credit, with
-- their agreement recorded: no money leaves anywhere.
--
--   invoice_adjustment_refunds   one row per payment row a correction gives back from: insert
--                                and read only. The table and its trigger hold the rule itself:
--                                a row cannot turn one way of paying into another, cannot give
--                                back more than its payment, and cash leaves the till it entered.
--   invoice_adjustments.back_as  + 'original' (given back the way it came; the parts say how).
--                                Rows written before this migration keep their value and have
--                                no parts; a further correction that gives money back on such an
--                                invoice is refused and goes to the accountant.
--
-- Additive only. No existing row is changed.
ALTER TABLE payments ADD CONSTRAINT payments_org_id_id_key UNIQUE (org_id, id);

ALTER TABLE invoice_adjustments DROP CONSTRAINT invoice_adjustments_back_as_check;
ALTER TABLE invoice_adjustments ADD CONSTRAINT invoice_adjustments_back_as_check CHECK (back_as IN ('cash', 'transfer', 'customer_credit', 'original'));

CREATE TABLE invoice_adjustment_refunds (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id         uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id      uuid NOT NULL,
  adjustment_id  uuid NOT NULL,
  -- The payment row of the invoice this part is given back from.
  payment_id     uuid NOT NULL,
  -- How that payment came in (copied from it, checked by the trigger).
  method         text NOT NULL CHECK (method IN ('cash', 'card', 'transfer', 'customer_credit')),
  -- How this part went back.
  back_as        text NOT NULL CHECK (back_as IN ('cash', 'transfer', 'customer_credit')),
  amount         bigint NOT NULL CHECK (amount > 0),
  -- Cash: the open shift whose drawer it left.
  pos_session_id uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id)      REFERENCES branches (org_id, id),
  FOREIGN KEY (org_id, adjustment_id)  REFERENCES invoice_adjustments (org_id, id),
  FOREIGN KEY (org_id, payment_id)     REFERENCES payments (org_id, id),
  FOREIGN KEY (org_id, pos_session_id) REFERENCES pos_sessions (org_id, id),
  -- The way it came, or kept as the customer's purchase credit. Never one kind of money as another.
  CHECK (back_as = method OR back_as = 'customer_credit'),
  CHECK ((back_as = 'cash') = (pos_session_id IS NOT NULL)),
  UNIQUE (adjustment_id, payment_id)
);
CREATE INDEX invoice_adjustment_refunds_payment_idx ON invoice_adjustment_refunds (org_id, payment_id);
CREATE INDEX invoice_adjustment_refunds_session_idx ON invoice_adjustment_refunds (org_id, pos_session_id) WHERE pos_session_id IS NOT NULL;

ALTER TABLE invoice_adjustment_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_adjustment_refunds FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON invoice_adjustment_refunds USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());
GRANT SELECT, INSERT ON invoice_adjustment_refunds TO lafta_app;

CREATE FUNCTION app_adjustment_refund_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
  SELECT COALESCE(sum(f.amount), 0) INTO given FROM invoice_adjustment_refunds f WHERE f.payment_id = NEW.payment_id;
  IF given + NEW.amount > p.amount THEN
    RAISE EXCEPTION 'more would go back than this payment brought in' USING ERRCODE = '23514';
  END IF;
  -- Cash leaves the till it was put in: a shift of the same register as the payment's shift.
  IF NEW.back_as = 'cash' AND NOT EXISTS (
       SELECT 1 FROM pos_sessions was JOIN pos_sessions now ON now.register_id = was.register_id
        WHERE was.id = p.pos_session_id AND now.id = NEW.pos_session_id) THEN
    RAISE EXCEPTION 'cash goes back from the till it was put in' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invoice_adjustment_refunds_guard BEFORE INSERT ON invoice_adjustment_refunds
  FOR EACH ROW EXECUTE FUNCTION app_adjustment_refund_guard();

-- Purchase credit that goes back as purchase credit is the customer's own: it needs no new
-- agreement. Money kept as credit still does; that is held by invoice_adjustments (back_as
-- 'customer_credit' needs consent) and by the service.
ALTER TABLE customer_credit_moves DROP CONSTRAINT customer_credit_moves_source;
ALTER TABLE customer_credit_moves ADD CONSTRAINT customer_credit_moves_source CHECK (
     (kind = 'kept'     AND amount > 0 AND num_nonnulls(receipt_id, pos_sale_id, return_id, reversal_id, adjustment_id) = 1 AND receipt_id IS NOT NULL)
  OR (kind = 'applied'  AND amount < 0 AND num_nonnulls(receipt_id, pos_sale_id, return_id, reversal_id, adjustment_id) = 1 AND pos_sale_id IS NOT NULL)
  OR (kind = 'returned' AND amount > 0 AND num_nonnulls(receipt_id, pos_sale_id, return_id, reversal_id, adjustment_id) = 1 AND return_id IS NOT NULL AND consent IS NOT NULL)
  OR (kind = 'reversed' AND amount < 0 AND num_nonnulls(receipt_id, pos_sale_id, return_id, reversal_id, adjustment_id) = 1 AND reversal_id IS NOT NULL)
  OR (kind = 'adjusted' AND amount > 0 AND num_nonnulls(receipt_id, pos_sale_id, return_id, reversal_id, adjustment_id) = 1 AND adjustment_id IS NOT NULL));
