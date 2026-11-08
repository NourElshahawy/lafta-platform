"use server";

// Form actions for the online store screens.
import { redirect } from "next/navigation";
import { withOrg, type Ctx, type Tx } from "@/server/kernel/db";
import { cancelOrder, confirmOrder, markDelivered, saveProduct, saveStore, shipOrder } from "@/modules/store/service";
import { errorMessage, poundsToPiasters, requireSession } from "../lib";

async function run(back: string, ok: string | ((r: never) => string), fn: (tx: Tx, ctx: Ctx) => Promise<unknown>): Promise<never> {
  const { user, org } = await requireSession();
  let target: string;
  try {
    const r = await withOrg(user.id, org.id, fn);
    target = `${back}?ok=${encodeURIComponent(typeof ok === "function" ? ok(r as never) : ok)}`;
  } catch (e) {
    target = `${back}?error=${encodeURIComponent(errorMessage(e))}`;
  }
  redirect(target);
}

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const on = (f: FormData, k: string) => f.get(k) === "on";

export async function saveStoreAction(f: FormData) {
  await run("/app/store/settings", on(f, "isPublished") ? "اتحفظ والمتجر منشور." : "اتحفظ. المتجر مش منشور لسه.", (tx, ctx) => saveStore(tx, ctx, {
    name: text(f, "name"), slug: text(f, "slug"), tagline: text(f, "tagline"), warehouseId: text(f, "warehouseId"),
    deliveryFee: poundsToPiasters(text(f, "deliveryFee") || "0"),
    freeDeliveryOver: text(f, "freeDeliveryOver") ? poundsToPiasters(text(f, "freeDeliveryOver")) : null,
    codEnabled: on(f, "codEnabled"), transferEnabled: on(f, "transferEnabled"), transferInstructions: text(f, "transferInstructions"),
    isPublished: on(f, "isPublished"),
  }));
}

export async function saveProductAction(f: FormData) {
  const publish = text(f, "publish") === "1";
  await run("/app/store/products", publish ? "المنتج بقى معروض في المتجر." : "المنتج اتشال من المتجر.", (tx, ctx) => saveProduct(tx, ctx, {
    itemId: text(f, "itemId"), description: text(f, "description"), imageUrl: text(f, "imageUrl"),
    position: Math.max(0, Math.round(Number(text(f, "position")) || 0)), isPublished: publish,
  }));
}

export async function orderAction(f: FormData) {
  const id = text(f, "orderId");
  const step = text(f, "step");
  if (step === "confirm") await run("/app/store", (r: { salesOrderNumber: string }) => `اتأكد الطلب واتعمل أمر البيع ${r.salesOrderNumber}.`, (tx, ctx) => confirmOrder(tx, ctx, id));
  if (step === "ship") await run("/app/store", "الطلب خرج للتوصيل واتخصم من المخزن.", (tx, ctx) => shipOrder(tx, ctx, id));
  if (step === "deliver") await run("/app/store", (r: { invoiceNumber: string }) => `اتسلّم. اتعملت الفاتورة ${r.invoiceNumber} واتسجل التحصيل.`, (tx, ctx) => markDelivered(tx, ctx, id));
  if (step === "cancel") await run("/app/store", "الطلب اتلغى والكمية رجعت للمخزن.", (tx, ctx) => cancelOrder(tx, ctx, id, text(f, "reason")));
  redirect("/app/store");
}
