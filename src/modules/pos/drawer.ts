// The cash in one till's drawer during one shift.
//
// The company's cash account (1101) is all its cash: every drawer and whatever is kept outside
// them. A drawer is one shift of one register: its opening cash, plus the cash that came into it
// (cash sales, cash payments and receipts taken at it), less the cash paid out of it (refunds of
// returns, money given back when an invoice is cancelled, and wrong collections reversed while
// the shift is still open). closeSession counts the drawer against this same figure.
//
// Cash that leaves a drawer is checked against THAT drawer, in the same transaction, with the
// shift locked: enough cash elsewhere in the company does not make a drawer able to pay.
import type { Tx } from "@/server/kernel/db";
import { AppError, notFound } from "@/server/kernel/errors";
import { toMinor } from "@/server/kernel/money";

/** What the drawer of this shift should hold now, in piasters. */
export async function drawerCash(tx: Tx, sessionId: string): Promise<number> {
  const r = await tx.query<{ opening: string; sales: string; got: string; out: string }>(
    `SELECT s.opening_cash AS opening,
            COALESCE((SELECT sum(total - credit_applied) FROM pos_sales WHERE session_id = s.id AND method = 'cash'), 0) AS sales,
            COALESCE((SELECT sum(amount) FROM payments WHERE pos_session_id = s.id AND method = 'cash' AND receipt_id IS NULL), 0)
              + COALESCE((SELECT sum(amount) FROM receipts WHERE pos_session_id = s.id AND method = 'cash'), 0) AS got,
            COALESCE((SELECT sum(amount) FROM refunds WHERE pos_session_id = s.id AND method = 'cash'), 0)
              + COALESCE((SELECT sum(amount) FROM receipt_reversals WHERE pos_session_id = s.id), 0)
              + COALESCE((SELECT sum(amount) FROM invoice_adjustment_refunds WHERE pos_session_id = s.id AND back_as = 'cash'), 0)
              -- corrections made before parts were kept (migration 0040) carry their shift themselves
              + COALESCE((SELECT sum(total - settled) FROM invoice_adjustments WHERE pos_session_id = s.id AND back_as = 'cash'), 0) AS out
       FROM pos_sessions s WHERE s.id = $1`,
    [sessionId],
  );
  const x = r.rows[0];
  if (!x) throw notFound("session");
  return toMinor(x.opening) + toMinor(x.sales) + toMinor(x.got) - toMinor(x.out);
}

/**
 * Cash is about to leave the drawer of the register a cashier sale was made at. Locks that
 * register's open shift for the rest of the transaction (sales, receipts and other pay-outs of
 * the shift wait behind it) and refuses when there is no open shift or the drawer holds less.
 * Returns the shift the cash leaves, to be recorded on the pay-out.
 */
export async function takeFromSaleDrawer(tx: Tx, posSaleId: string, amount: number): Promise<string> {
  const s = await tx.query<{ id: string }>(
    `SELECT s2.id FROM pos_sales p JOIN pos_sessions s ON s.id = p.session_id
       JOIN pos_sessions s2 ON s2.register_id = s.register_id AND s2.status = 'open'
      WHERE p.id = $1 FOR UPDATE OF s2`,
    [posSaleId],
  );
  const sessionId = s.rows[0]?.id;
  if (!sessionId) throw new AppError(409, "drawer_closed", "the till this sale was made at has no open shift to pay cash from");
  return takeFromDrawer(tx, sessionId, amount);
}

/**
 * The open shift of the till that shift `sessionId` belongs to: where cash that was put in that
 * till goes back from (the same shift while it is open, the till's next shift after it closed).
 * Not locked here; takeFromDrawer locks it and checks it again.
 */
export async function openShiftOfTill(tx: Tx, sessionId: string): Promise<string> {
  const s = await tx.query<{ id: string }>(
    "SELECT s2.id FROM pos_sessions s JOIN pos_sessions s2 ON s2.register_id = s.register_id AND s2.status = 'open' WHERE s.id = $1", [sessionId],
  );
  if (!s.rows[0]) throw new AppError(409, "drawer_closed", "the till this cash was put in has no open shift to pay it back from");
  return s.rows[0].id;
}

/** The same check for a named shift: it must be open and hold the amount. */
export async function takeFromDrawer(tx: Tx, sessionId: string, amount: number): Promise<string> {
  const s = await tx.query<{ status: string }>("SELECT status FROM pos_sessions WHERE id = $1 FOR UPDATE", [sessionId]);
  if (!s.rows[0]) throw notFound("session");
  if (s.rows[0].status !== "open") throw new AppError(409, "drawer_closed", "this shift is closed and counted; cash cannot leave its drawer");
  const has = await drawerCash(tx, sessionId);
  if (amount > has) throw new AppError(409, "drawer_short", `the drawer holds ${has}, not ${amount}`);
  return sessionId;
}
