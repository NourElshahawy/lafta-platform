import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/server/kernel/db";
import { AppError } from "@/server/kernel/errors";
import { publicRoute, readJson, setSessionCookie } from "@/server/kernel/http";
import { assertNotLimited, clientIp, hit, LIMITS } from "@/server/kernel/rate-limit";
import { signIn } from "@/modules/identity/service";

const schema = z.object({ email: z.string().max(320), password: z.string().max(200) });

/**
 * Signs in. Too many failed tries for one email, or too many tries from one
 * address, answer 429 before the password is even checked. The answer for a
 * wrong password and for an unknown email is the same.
 */
export const POST = publicRoute(async ({ req }) => {
  const { email, password } = schema.parse(await readJson(req));
  const ip = clientIp(req.headers);
  const emailKey = email.trim().toLowerCase();
  await assertNotLimited([{ limit: LIMITS.loginEmail, key: emailKey }, { limit: LIMITS.loginIp, key: ip }]);
  if (ip) await hit(LIMITS.loginIp, ip);
  try {
    const { user, token } = await withUser(null, (tx) => signIn(tx, email, password));
    const res = NextResponse.json({ user });
    setSessionCookie(res, token);
    return res;
  } catch (e) {
    if (e instanceof AppError && e.code === "bad_credentials") await hit(LIMITS.loginEmail, emailKey);
    throw e;
  }
});
