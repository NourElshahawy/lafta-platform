import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { withUser } from "@/server/kernel/db";
import { publicRoute, SESSION_COOKIE } from "@/server/kernel/http";
import { signOut } from "@/modules/identity/service";

export const POST = publicRoute(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (token) await withUser(null, (tx) => signOut(tx, token));
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
});
