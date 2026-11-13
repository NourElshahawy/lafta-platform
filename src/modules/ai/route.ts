// A route inside one organization that may call the AI. Unlike orgRoute it
// opens no transaction itself, so a slow AI answer never holds a database
// connection; the handler opens its own short transactions.
import { NextResponse, type NextRequest } from "next/server";
import type { User } from "@/modules/identity/service";
import { isUuid } from "@/server/kernel/db";
import { notFound, unauthorized } from "@/server/kernel/errors";
import { assertJsonWrite, errorResponse, readJson, userFromRequest } from "@/server/kernel/http";

export function orgAiRoute<P extends Record<string, string> & { orgId: string }>(
  fn: (args: { user: User; params: P; body: Record<string, unknown> }) => Promise<unknown>,
) {
  return async (req: NextRequest, { params }: { params: Promise<P> }) => {
    try {
      assertJsonWrite(req);
      const user = await userFromRequest(req);
      if (!user) throw unauthorized();
      const p = await params;
      if (!isUuid(p.orgId)) throw notFound("organization");
      const body = req.method === "GET" ? {} : await readJson(req);
      return NextResponse.json((await fn({ user, params: p, body })) ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}
