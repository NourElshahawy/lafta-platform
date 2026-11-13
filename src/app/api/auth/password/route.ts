import { z } from "zod";
import { readJson, SESSION_COOKIE, userRoute } from "@/server/kernel/http";
import { changePassword } from "@/modules/identity/accounts";

const schema = z.object({ current: z.string().max(200), next: z.string().max(200) });

/** Changes the signed-in person's password: { current, next }. Other devices are signed out. */
export const POST = userRoute(async ({ req, user }) => {
  const d = schema.parse(await readJson(req));
  return changePassword(user.id, req.cookies.get(SESSION_COOKIE)?.value ?? "", d);
});
