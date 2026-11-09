import { NextResponse } from "next/server";
import { z } from "zod";
import { publicRoute, readJson } from "@/server/kernel/http";
import { clientIp } from "@/server/kernel/rate-limit";
import { requestPasswordReset } from "@/modules/identity/accounts";

const schema = z.object({ email: z.string().max(320) });

/** Asks for a recovery link: { email }. The answer is the same whether the account exists or not. */
export const POST = publicRoute(async ({ req }) => {
  const { email } = schema.parse(await readJson(req));
  await requestPasswordReset(email, clientIp(req.headers));
  return NextResponse.json({ ok: true, message: "if this email has an account, a recovery link was sent" });
});
