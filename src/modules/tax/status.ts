// A company's VAT registration status (ERP-TAX-STATUS-2026-11-14) and the one rule built on it:
// what rate a SALE line carries.
//   registered      the item's or service's own rate
//   not_registered  no VAT at all: the company may not charge it, whatever a rate field says
//   unknown         the owner has not answered: no sale document is issued until they do
// Not being registered is not a zero rate and not an exemption. Documents keep the rate and tax
// they were issued with (each line stores them), so changing the status never rewrites an old one.
// Purchases are untouched: a supplier's bill carries the tax the supplier charged.
// The legal detail (thresholds, exemptions, receipt wording) is NOT decided here: Q-TAX-01.
import type { Ctx, Tx } from "@/server/kernel/db";
import { requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, invalid } from "@/server/kernel/errors";

export const VAT_STATUSES = ["unknown", "not_registered", "registered"] as const;
export type VatStatus = (typeof VAT_STATUSES)[number];
export const VAT_STATUS_AR: Record<VatStatus, string> = {
  unknown: "لسه ماتحددش",
  not_registered: "مش مسجّل في ضريبة القيمة المضافة",
  registered: "مسجّل في ضريبة القيمة المضافة",
};

export async function vatStatus(tx: Tx): Promise<VatStatus> {
  const r = await tx.query<{ vat_status: VatStatus }>("SELECT vat_status FROM organizations WHERE id = app_current_org()");
  return r.rows[0]?.vat_status ?? "unknown";
}

/** The owner's answer (org.manage, audited). Only later documents follow it. */
export async function setVatStatus(tx: Tx, ctx: Ctx, status: string): Promise<void> {
  requirePermission(ctx.access, "org.manage");
  if (status !== "registered" && status !== "not_registered") throw invalid("choose registered or not registered");
  const before = await vatStatus(tx);
  if (before === status) return;
  await tx.query("UPDATE organizations SET vat_status = $1, vat_status_changed_at = now() WHERE id = app_current_org()", [status]);
  await audit(tx, ctx, "org.vat_status", "organization", ctx.orgId, { from: before, to: status });
}

/**
 * The rate a sale line carries, given the item's own rate. Called where a sale's tax is fixed
 * (the cashier, a sales order, a booking). Refuses while the status is unknown.
 */
export async function saleTaxRate(tx: Tx): Promise<(itemTaxBp: number) => number> {
  const s = await vatStatus(tx);
  if (s === "unknown") throw new AppError(409, "vat_status_needed", "say first whether the company is registered for VAT");
  return s === "registered" ? (bp) => bp : () => 0;
}
