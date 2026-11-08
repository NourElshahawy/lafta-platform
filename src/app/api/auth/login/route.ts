import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/server/kernel/db";
import { publicRoute, readJson, setSessionCookie } from "@/server/kernel/http";
import { signIn } from "@/modules/identity/service";

const schema = z.object({ email: z.string(), password: z.string() });

export const POST = publicRoute(async ({ req }) => {
  const { email, password } = schema.parse(await readJson(req));
  const { user, token } = await withUser(null, (tx) => signIn(tx, email, password));
  const res = NextResponse.json({ user });
  setSessionCookie(res, token);
  return res;
});
