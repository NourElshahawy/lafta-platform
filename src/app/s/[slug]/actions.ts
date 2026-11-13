"use server";

// What a store visitor can do: change the cart and place the order.
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ZodError } from "zod";
import { withVisitor } from "@/server/kernel/db";
import { AppError } from "@/server/kernel/errors";
import { openPublicStore, placeOrder } from "@/modules/store/service";
import { readCart, writeCart } from "./cart-cookie";
import { limitStoreOrder, RateLimitedError } from "@/server/kernel/rate-limit";

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const cleanSlug = (s: string) => (/^[a-z0-9-]{3,40}$/.test(s) ? s : "x");

export async function addToCartAction(f: FormData) {
  const slug = cleanSlug(text(f, "slug"));
  const itemId = text(f, "itemId");
  const qty = Math.max(1, Math.min(99, Math.round(Number(text(f, "qty")) || 1)));
  const cart = await readCart(slug);
  const line = cart.find((l) => l.itemId === itemId);
  if (line) line.qty = Math.min(99, line.qty + qty);
  else cart.push({ itemId, qty });
  await writeCart(slug, cart);
  redirect(`/s/${slug}?added=1`);
}

export async function updateCartAction(f: FormData) {
  const slug = cleanSlug(text(f, "slug"));
  const itemId = text(f, "itemId");
  const qty = Math.max(0, Math.min(99, Math.round(Number(text(f, "qty")) || 0)));
  const cart = (await readCart(slug)).map((l) => (l.itemId === itemId ? { ...l, qty } : l));
  await writeCart(slug, cart);
  redirect(`/s/${slug}/cart`);
}

function visitorMessage(e: unknown): string {
  if (e instanceof RateLimitedError) return "اتبعت طلبات كتير في وقت قصير. استنى شوية وجرّب تاني.";
  if (e instanceof ZodError) return "راجع الاسم ورقم الموبايل والعنوان.";
  if (e instanceof AppError) {
    if (e.code === "insufficient_stock") {
      const m = e.message.match(/only (\d+) left of (.+)$/);
      return m ? `المتاح من «${m[2]}» ${m[1]} بس. عدّل الكمية وكمّل.` : "فيه منتج الكمية المتاحة منه مش كفاية.";
    }
    if (e.code === "unavailable") return "فيه منتج في السلة مابقاش متاح. شيله وكمّل.";
    if (e.code === "too_many_pending") return "الرقم ده عليه طلبات لسه المتجر ماأكدهاش. استنى تأكيدها أو كلّم المتجر.";
    if (e.code === "store_busy") return "المتجر عنده طلبات كتير مستنية تأكيد دلوقتي. جرّب تاني بعد شوية.";
    if (e.code === "held_for_review") return "الكمية دي أكبر من اللي ينفع يتحجز قبل ما المتجر يأكد الطلبات اللي قبلك. قلّل الكمية أو كلّم المتجر.";
    if (e.code === "not_found") return "المتجر ده مش متاح دلوقتي.";
  }
  return "حصلت مشكلة، جرّب تاني.";
}

export async function checkoutAction(f: FormData) {
  const slug = cleanSlug(text(f, "slug"));
  const cart = await readCart(slug);
  let target: string;
  try {
    if (cart.length === 0) throw new AppError(400, "invalid", "empty cart");
    await limitStoreOrder(await headers(), slug, text(f, "phone"));
    const r = await withVisitor(async (tx, enter) => {
      const store = await openPublicStore(tx, enter, slug);
      if (!store) throw new AppError(404, "not_found", "store");
      return placeOrder(tx, {
        name: text(f, "name"), phone: text(f, "phone"), address: text(f, "address"), city: text(f, "city"), notes: text(f, "notes"),
        paymentMethod: text(f, "paymentMethod") === "transfer" ? "transfer" : "cod", lines: cart, idempotencyKey: text(f, "formKey") || undefined,
      });
    });
    await writeCart(slug, []);
    target = `/s/${slug}/o/${r.token}`;
  } catch (e) {
    target = `/s/${slug}/cart?error=${encodeURIComponent(visitorMessage(e))}`;
  }
  redirect(target);
}
