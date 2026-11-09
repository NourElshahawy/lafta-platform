import { NextResponse } from "next/server";
import { z } from "zod";
import { publicRoute, readJson } from "@/server/kernel/http";
import { clientIp } from "@/server/kernel/rate-limit";
import { resetPassword } from "@/modules/identity/accounts";

const schema = z.object({ token: z.string().max(100), password: z.string().max(200) });

/** Sets a new password from a recovery link: { token, password }. Every session of the account ends. */
export const POST = publicRoute(async ({ req }) => {
  const { token, password } = schema.parse(await readJson(req));
  await resetPassword(token, password, clientIp(req.headers));
  return NextResponse.json({ ok: true });
});
