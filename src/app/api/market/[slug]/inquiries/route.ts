import { NextResponse, type NextRequest } from "next/server";
import { withVisitor } from "@/server/kernel/db";
import { assertJsonWrite, errorResponse, readJson } from "@/server/kernel/http";
import { notFound } from "@/server/kernel/errors";
import { sendInquiry } from "@/modules/marketplace/service";
import { limitPublicForm } from "@/server/kernel/rate-limit";

/** A visitor's question to a listed business: { name, phone, message }. Becomes a CRM lead. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    assertJsonWrite(req);
    const { slug } = await params;
    const body = await readJson(req);
    await limitPublicForm(req.headers, `market:${slug}`);
    const r = await withVisitor((tx, enter) => sendInquiry(tx, enter, slug, body as never));
    if (!r.sent) throw notFound("listing");
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
