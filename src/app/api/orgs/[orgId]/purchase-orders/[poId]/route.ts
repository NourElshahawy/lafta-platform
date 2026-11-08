import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import { approvePurchaseOrder, cancelPurchaseOrder, createVendorBill, receivePurchaseOrder } from "@/modules/purchasing/service";

const schema = z.object({ action: z.enum(["approve", "cancel", "receive", "bill"]) }).loose();

/** {action: "approve" | "cancel"} or {action: "receive", lines, idempotencyKey?} or {action: "bill", supplierRef, lines?}. */
export const POST = orgRoute<{ orgId: string; poId: string }>(async ({ tx, ctx, params, body }) => {
  const { action } = schema.parse(body);
  if (action === "approve") await approvePurchaseOrder(tx, ctx, params.poId);
  else if (action === "cancel") await cancelPurchaseOrder(tx, ctx, params.poId);
  else if (action === "receive") return receivePurchaseOrder(tx, ctx, params.poId, body as never);
  else return createVendorBill(tx, ctx, params.poId, body as never);
  return { ok: true };
});
