// What sign-up records when the new owner chooses their systems on the sign-up form itself
// (founder direction of 2026-11-14, UX-ONBOARD-01): the choice is saved once, in the same
// transaction as the company, so there is no second "choose your systems" screen.
//   - Every offered product gets a row (on or off): the choice is on record and audited.
//     Nothing is deleted; the owner can switch a product on later from the settings.
//   - A company that chose the ERP gets what a first sale needs without a setup screen
//     (UX-POS-01): its first branch already brought «المخزن الرئيسي» (createOrganization), and one
//     till is added to it. No stock, money or staff is created.
// A deferred product is never switched on here: it is closed for every company anyway.
import type { Tx } from "@/server/kernel/db";
import { audit } from "@/server/kernel/audit";
import { invalid } from "@/server/kernel/errors";
import { isOffered, PRODUCT_KEYS, type ProductKey } from "@/modules/products/activation";

export const DEFAULT_BRANCH_NAME = "الفرع الرئيسي";
export const DEFAULT_REGISTER_NAME = "الكاشير";

/** The offered products among what was asked; refuses an empty or unavailable choice. */
export function initialProducts(asked: readonly string[]): ProductKey[] {
  const chosen = PRODUCT_KEYS.filter((p) => asked.includes(p));
  if (chosen.length === 0 || chosen.some((p) => !isOffered(p)) || asked.some((a) => !(PRODUCT_KEYS as readonly string[]).includes(a))) {
    throw invalid("choose at least one of the systems LAFTA offers now");
  }
  return chosen;
}

/** Runs inside the sign-up transaction (withNewOrg), right after createOrganization. */
export async function recordInitialChoice(tx: Tx, who: { orgId: string; userId: string }, chosen: readonly ProductKey[]): Promise<void> {
  for (const product of PRODUCT_KEYS.filter((p) => isOffered(p))) {
    const enabled = chosen.includes(product);
    await tx.query(
      "INSERT INTO product_directory (org_id, product, enabled, changed_by) VALUES ($1, $2, $3, $4)",
      [who.orgId, product, enabled, who.userId],
    );
    await audit(tx, who, enabled ? "product.enable" : "product.disable", "organization", who.orgId, { product, at: "signup" });
  }
  if (chosen.includes("erp")) {
    const w = await tx.query<{ id: string; branch_id: string }>("SELECT id, branch_id FROM warehouses WHERE org_id = $1 ORDER BY created_at LIMIT 1", [who.orgId]);
    if (w.rows[0]) {
      const r = await tx.query<{ id: string }>(
        "INSERT INTO pos_registers (org_id, branch_id, warehouse_id, name) VALUES ($1, $2, $3, $4) RETURNING id",
        [who.orgId, w.rows[0].branch_id, w.rows[0].id, DEFAULT_REGISTER_NAME],
      );
      await audit(tx, who, "pos.register.create", "pos_register", r.rows[0]!.id, { name: DEFAULT_REGISTER_NAME, at: "signup" });
    }
  }
}
