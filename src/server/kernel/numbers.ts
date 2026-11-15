import type { Tx } from "./db";
import { lockOrder } from "./lock-order";

/**
 * Next gap-free document number for this organization, kind and year, such
 * as PO-2026-000001. The counter row is locked until the transaction ends, so
 * two requests never get the same number and a rolled-back one leaves no gap.
 */
export async function nextNumber(tx: Tx, orgId: string, prefix: string, date: string): Promise<string> {
  const year = Number(date.slice(0, 4));
  lockOrder(tx, "number", `${prefix}:${year}`); // the counter row is locked last (kernel/lock-order.ts)
  const r = await tx.query<{ last_number: number }>(
    `INSERT INTO doc_counters (org_id, kind, year, last_number) VALUES ($1, $2, $3, 1)
     ON CONFLICT (org_id, kind, year) DO UPDATE SET last_number = doc_counters.last_number + 1
     RETURNING last_number`,
    [orgId, prefix, year],
  );
  return `${prefix}-${year}-${String(r.rows[0]!.last_number).padStart(6, "0")}`;
}

/** The organization's local date today (YYYY-MM-DD). */
export async function orgToday(tx: Tx): Promise<string> {
  const r = await tx.query<{ d: string }>(
    "SELECT to_char(now() AT TIME ZONE timezone, 'YYYY-MM-DD') AS d FROM organizations WHERE id = app_current_org()",
  );
  return r.rows[0]!.d;
}
