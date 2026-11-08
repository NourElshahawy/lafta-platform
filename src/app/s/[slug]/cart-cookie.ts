// The visitor's cart lives in a cookie for this store only: [[itemId, qty], ...].
import { cookies } from "next/headers";
import type { CartLine } from "@/modules/store/service";

const name = (slug: string) => `cart_${slug.replace(/[^a-z0-9-]/g, "")}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function readCart(slug: string): Promise<CartLine[]> {
  const raw = (await cookies()).get(name(slug))?.value;
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v
      .filter((x): x is [string, number] => Array.isArray(x) && typeof x[0] === "string" && UUID.test(x[0]) && Number.isInteger(x[1]) && x[1] > 0 && x[1] <= 99)
      .slice(0, 30)
      .map(([itemId, qty]) => ({ itemId, qty }));
  } catch {
    return [];
  }
}

export async function writeCart(slug: string, cart: CartLine[]): Promise<void> {
  const jar = await cookies();
  const lines = cart.filter((l) => l.qty > 0).slice(0, 30);
  if (lines.length === 0) {
    jar.delete(name(slug));
    return;
  }
  jar.set(name(slug), JSON.stringify(lines.map((l) => [l.itemId, Math.min(99, l.qty)])), {
    httpOnly: true, sameSite: "lax", path: `/s/${slug}`, maxAge: 60 * 60 * 24 * 7, secure: process.env.NODE_ENV === "production",
  });
}
