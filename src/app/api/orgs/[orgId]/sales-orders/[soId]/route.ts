import { z } from "zod";
import { orgRoute } from "@/server/kernel/http";
import { cancelSalesOrder, confirmSalesOrder, deliverSalesOrder, invoiceSalesOrder } from "@/modules/sales/service";

const schema = z.object({ action: z.enum(["confirm", "deliver", "invoice", "cancel"]) });

export const POST = orgRoute<{ orgId: string; soId: string }>(async ({ tx, ctx, params, body }) => {
  const { action } = schema.parse(body);
  if (action === "confirm") await confirmSalesOrder(tx, ctx, params.soId);
  else if (action === "deliver") return deliverSalesOrder(tx, ctx, params.soId);
  else if (action === "invoice") return invoiceSalesOrder(tx, ctx, params.soId);
  else await cancelSalesOrder(tx, ctx, params.soId);
  return { ok: true };
});
