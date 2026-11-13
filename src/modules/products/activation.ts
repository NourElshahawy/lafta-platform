// Which LAFTA products a company uses (D-UX-001). A product that is off keeps
// its data, but its workspace shows "not active" and its permissions are taken
// away from every member in loadAccess, so every screen, form action and API
// of that product refuses on the server, whatever the URL. Public pages of a
// product that is off stop too (store, website and portal, directory).
//
// Defaults: every product is on (no row = on), so existing companies keep all
// they had. Who may switch products, and whether the plan decides it, are open
// questions; for now it needs org.manage and is audited.
import { z } from "zod";
import type { Ctx, Tx } from "@/server/kernel/db";
import { requirePermission } from "@/server/kernel/access";
import { audit } from "@/server/kernel/audit";
import type { Permission } from "@/server/kernel/permissions";

export const PRODUCT_KEYS = ["booking", "crm", "erp", "operations", "store", "website", "marketplace"] as const;
export type ProductKey = (typeof PRODUCT_KEYS)[number];

/**
 * Permissions that belong to one product only. Shared ones (invoices,
 * payments, the journal, reports, expenses, company settings) stay, because
 * other products and the books depend on them.
 */
export const PRODUCT_PERMISSIONS: Record<ProductKey, readonly Permission[]> = {
  booking: ["booking.view", "booking.manage"],
  crm: ["crm.view", "crm.manage"],
  erp: [
    "inventory.view", "inventory.manage", "purchase.manage", "purchase.approve", "sales.manage", "pos.sell", "pos.manage",
    "price.override", "discount.give", "price.manage", "return.approve", "return.refund", "manufacturing.manage", "assets.manage",
    "payroll.manage", "payroll.approve",
  ],
  operations: ["ops.view", "ops.work", "ops.manage"],
  store: ["store.view", "store.manage"],
  website: ["site.view", "site.manage"],
  marketplace: ["market.manage"],
};

/** Products switched off in the current company. */
export async function disabledProducts(tx: Tx): Promise<Set<ProductKey>> {
  const r = await tx.query<{ product: ProductKey }>(
    "SELECT product FROM product_directory WHERE org_id = app_current_org() AND NOT enabled",
  );
  return new Set(r.rows.map((x) => x.product));
}

export async function productEnabled(tx: Tx, product: ProductKey): Promise<boolean> {
  const r = await tx.query<{ on: boolean }>("SELECT app_product_enabled(app_current_org(), $1) AS on", [product]);
  return r.rows[0]!.on;
}

export const productSwitchSchema = z.object({ product: z.enum(PRODUCT_KEYS), enabled: z.boolean() });

/** Switches a product on or off for the company (org.manage, audited). Data is never touched. */
export async function setProductEnabled(tx: Tx, ctx: Ctx, input: z.input<typeof productSwitchSchema>): Promise<void> {
  requirePermission(ctx.access, "org.manage");
  const d = productSwitchSchema.parse(input);
  await tx.query(
    `INSERT INTO product_directory (org_id, product, enabled, changed_by) VALUES ($1, $2, $3, $4)
     ON CONFLICT (org_id, product) DO UPDATE SET enabled = $3, changed_by = $4, changed_at = now()`,
    [ctx.orgId, d.product, d.enabled, ctx.userId],
  );
  await audit(tx, ctx, d.enabled ? "product.enable" : "product.disable", "organization", ctx.orgId, { product: d.product });
}
