// Which branches each digital product serves (decisions D-ORG-006 to D-ORG-010).
//
// - Linking a branch to a product is always an explicit step (D-ORG-007).
// - A link alone does not show the branch to customers; activation is a
//   separate step (D-ORG-008) that needs the product's essential readiness
//   checks to pass, while missing nice-to-haves are only warnings (D-ORG-009).
// - If an active branch later loses an essential check, only the affected new
//   customer actions stop and the dashboard warns the managers (D-ORG-010).
//   Existing orders and bookings are never cancelled or moved by this.
//
// Who may link and activate is still open; for now it is whoever manages
// branches for the whole company (branches.manage company-wide).
import type { Ctx, Tx } from "@/server/kernel/db";
import { requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import { AppError, notFound } from "@/server/kernel/errors";

export const BRANCH_PRODUCTS = {
  booking: "الحجوزات",
  store: "المتجر الإلكتروني",
  website: "الموقع",
  marketplace: "دليل لفتة",
} as const;
export type BranchProduct = keyof typeof BRANCH_PRODUCTS;
export const isBranchProduct = (p: string): p is BranchProduct => p in BRANCH_PRODUCTS;

export interface Check { key: string; labelAr: string; essential: boolean; ok: boolean }

/** The readiness checks of one product in one branch. The lists are a first proposal; the decision leaves them open. */
export async function readiness(tx: Tx, product: BranchProduct, branchId: string): Promise<Check[]> {
  const r = await tx.query<{ address: boolean; providers: number; services: number; warehouses: number; store: boolean }>(
    `SELECT coalesce(length(trim(b.address)) > 0, false) AS address,
            (SELECT count(*)::int FROM providers WHERE branch_id = b.id AND is_active) AS providers,
            (SELECT count(*)::int FROM services WHERE is_active) AS services,
            (SELECT count(*)::int FROM warehouses WHERE branch_id = b.id AND is_active) AS warehouses,
            EXISTS (SELECT 1 FROM stores) AS store
       FROM branches b WHERE b.id = $1 AND b.is_active`,
    [branchId],
  );
  const x = r.rows[0];
  if (!x) throw notFound("branch");
  const address: Check = { key: "address", labelAr: "عنوان الفرع مكتوب", essential: false, ok: x.address };
  switch (product) {
    case "booking":
      return [
        { key: "provider", labelAr: "فيه مقدّم خدمة شغال في الفرع", essential: true, ok: x.providers > 0 },
        { key: "service", labelAr: "فيه خدمة واحدة على الأقل متاحة", essential: true, ok: x.services > 0 },
        address,
      ];
    case "store":
      return [
        { key: "warehouse", labelAr: "فيه مخزن للفرع يتشحن منه", essential: true, ok: x.warehouses > 0 },
        { key: "store", labelAr: "إعدادات المتجر متعملة", essential: false, ok: x.store },
        address,
      ];
    case "website":
    case "marketplace":
      return [address];
  }
}

export type LinkStatus = "none" | "assigned" | "active";

export interface ProductBranchRow {
  product: BranchProduct; branchId: string; branchName: string; status: LinkStatus; checks: Check[]; ready: boolean;
}

export async function productBranchMatrix(tx: Tx, ctx: Ctx): Promise<ProductBranchRow[]> {
  requirePermission(ctx.access, "branches.manage");
  const branches = await tx.query<{ id: string; name: string }>("SELECT id, name FROM branches WHERE is_active ORDER BY created_at");
  const links = await tx.query<{ product: BranchProduct; branch_id: string; status: "assigned" | "active" }>("SELECT product, branch_id, status FROM product_branches");
  const rows: ProductBranchRow[] = [];
  for (const product of Object.keys(BRANCH_PRODUCTS) as BranchProduct[]) {
    for (const b of branches.rows) {
      const checks = await readiness(tx, product, b.id);
      const link = links.rows.find((l) => l.product === product && l.branch_id === b.id);
      rows.push({ product, branchId: b.id, branchName: b.name, status: link?.status ?? "none", checks, ready: checks.every((c) => !c.essential || c.ok) });
    }
  }
  return rows;
}

async function lockLink(tx: Tx, product: BranchProduct, branchId: string) {
  const r = await tx.query<{ status: "assigned" | "active" }>(
    "SELECT status FROM product_branches WHERE product = $1 AND branch_id = $2 FOR UPDATE", [product, branchId]);
  return r.rows[0] ?? null;
}

/** Links a branch to a product, for staff to prepare it. Customers do not see it yet. */
export async function assignBranch(tx: Tx, ctx: Ctx, product: BranchProduct, branchId: string): Promise<void> {
  requirePermission(ctx.access, "branches.manage");
  if (!isBranchProduct(product)) throw notFound("product");
  const b = await tx.query("SELECT 1 FROM branches WHERE id = $1 AND is_active", [branchId]);
  if (!b.rowCount) throw notFound("branch");
  await tx.query(
    "INSERT INTO product_branches (org_id, product, branch_id, assigned_by) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
    [ctx.orgId, product, branchId, ctx.userId],
  );
  await audit(tx, ctx, "product.branch_assign", "branch", branchId, { product });
}

/** Shows a linked branch to customers, when every essential check passes. Returns the warnings that remain. */
export async function activateBranch(tx: Tx, ctx: Ctx, product: BranchProduct, branchId: string): Promise<Check[]> {
  requirePermission(ctx.access, "branches.manage");
  const link = await lockLink(tx, product, branchId);
  if (!link) throw new AppError(409, "not_assigned", "link the branch to this product first");
  const checks = await readiness(tx, product, branchId);
  const missing = checks.filter((c) => c.essential && !c.ok);
  if (missing.length) throw new AppError(409, "not_ready", `not ready: ${missing.map((c) => c.key).join(", ")}`);
  await tx.query(
    "UPDATE product_branches SET status = 'active', activated_by = $3, activated_at = now() WHERE product = $1 AND branch_id = $2",
    [product, branchId, ctx.userId],
  );
  await audit(tx, ctx, "product.branch_activate", "branch", branchId, { product, warnings: checks.filter((c) => !c.ok).map((c) => c.key) });
  return checks.filter((c) => !c.ok);
}

/** Hides the branch from customers again; it stays linked. Existing orders and bookings are untouched. */
export async function deactivateBranch(tx: Tx, ctx: Ctx, product: BranchProduct, branchId: string): Promise<void> {
  requirePermission(ctx.access, "branches.manage");
  const link = await lockLink(tx, product, branchId);
  if (!link) throw notFound("link");
  await tx.query("UPDATE product_branches SET status = 'assigned', activated_by = NULL, activated_at = NULL WHERE product = $1 AND branch_id = $2", [product, branchId]);
  await audit(tx, ctx, "product.branch_deactivate", "branch", branchId, { product });
}

/** Removes the link. An active branch must be deactivated first. */
export async function unassignBranch(tx: Tx, ctx: Ctx, product: BranchProduct, branchId: string): Promise<void> {
  requirePermission(ctx.access, "branches.manage");
  const link = await lockLink(tx, product, branchId);
  if (!link) throw notFound("link");
  if (link.status === "active") throw new AppError(409, "still_active", "hide the branch from customers first");
  await tx.query("DELETE FROM product_branches WHERE product = $1 AND branch_id = $2", [product, branchId]);
  await audit(tx, ctx, "product.branch_unassign", "branch", branchId, { product });
}

/** For customer actions: is this branch shown to customers in this product and still ready? */
export async function customerAvailable(tx: Tx, product: BranchProduct, branchId: string): Promise<boolean> {
  const link = await tx.query<{ status: string }>("SELECT status FROM product_branches WHERE product = $1 AND branch_id = $2", [product, branchId]);
  if (link.rows[0]?.status !== "active") return false;
  return (await readiness(tx, product, branchId)).every((c) => !c.essential || c.ok);
}

/** Active branches that lost an essential check (for the dashboard, D-ORG-010). */
export async function brokenActiveBranches(tx: Tx): Promise<{ product: BranchProduct; branchId: string }[]> {
  const links = await tx.query<{ product: BranchProduct; branch_id: string }>(
    "SELECT pb.product, pb.branch_id FROM product_branches pb JOIN branches b ON b.id = pb.branch_id WHERE pb.status = 'active' AND b.is_active");
  const out: { product: BranchProduct; branchId: string }[] = [];
  for (const l of links.rows) {
    if (!(await readiness(tx, l.product, l.branch_id)).every((c) => !c.essential || c.ok)) out.push({ product: l.product, branchId: l.branch_id });
  }
  return out;
}
