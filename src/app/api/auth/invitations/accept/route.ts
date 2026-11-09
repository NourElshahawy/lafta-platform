import { NextResponse } from "next/server";
import { z } from "zod";
import { publicRoute, readJson, setSessionCookie } from "@/server/kernel/http";
import { clientIp } from "@/server/kernel/rate-limit";
import { acceptInvitation } from "@/modules/identity/accounts";

const schema = z.object({ token: z.string().max(100), password: z.string().max(200), name: z.string().max(120).optional() });

/** Accepts an invitation: { token, password, name? }. Signs the person in. */
export const POST = publicRoute(async ({ req }) => {
  const d = schema.parse(await readJson(req));
  const r = await acceptInvitation(d.token, { password: d.password, name: d.name }, clientIp(req.headers));
  const res = NextResponse.json({ ok: true, orgId: r.orgId });
  setSessionCookie(res, r.sessionToken);
  res.cookies.set("lafta_org", r.orgId, { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production" });
  return res;
});
