// A route for visitors of a published online store (no account). The store
// address in the URL decides the organization; fn runs inside it.
import { NextResponse, type NextRequest } from "next/server";
import { withVisitor, type Tx } from "@/server/kernel/db";
import { notFound } from "@/server/kernel/errors";
import { assertJsonWrite, errorResponse, readJson } from "@/server/kernel/http";
import { openPublicStore, type PublicStore } from "./service";

export function storeRoute<P extends { slug: string }>(
  fn: (args: { req: NextRequest; tx: Tx; store: PublicStore; params: P; body: Record<string, unknown> }) => Promise<unknown>,
  /** Runs before the transaction opens (rate limits). */
  before?: (args: { req: NextRequest; params: P; body: Record<string, unknown> }) => Promise<void>,
) {
  return async (req: NextRequest, { params }: { params: Promise<P> }) => {
    try {
      assertJsonWrite(req);
      const p = await params;
      const body = req.method === "GET" ? {} : await readJson(req);
      if (before) await before({ req, params: p, body });
      const result = await withVisitor(async (tx, enterOrg) => {
        const store = await openPublicStore(tx, enterOrg, p.slug);
        if (!store) throw notFound("store");
        return fn({ req, tx, store, params: p, body });
      });
      return NextResponse.json(result ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}
