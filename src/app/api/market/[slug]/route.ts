import { NextResponse, type NextRequest } from "next/server";
import { withVisitor } from "@/server/kernel/db";
import { errorResponse } from "@/server/kernel/http";
import { notFound } from "@/server/kernel/errors";
import { publicListing } from "@/modules/marketplace/service";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const listing = await withVisitor(async (tx) => publicListing(tx, (await params).slug));
    if (!listing) throw notFound("listing");
    return NextResponse.json({ listing });
  } catch (e) {
    return errorResponse(e);
  }
}
