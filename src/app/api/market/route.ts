import { NextResponse, type NextRequest } from "next/server";
import { withVisitor } from "@/server/kernel/db";
import { errorResponse } from "@/server/kernel/http";
import { searchListings } from "@/modules/marketplace/service";

/** Public search of the LAFTA marketplace: ?q=&category=&city= */
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const listings = await withVisitor((tx) => searchListings(tx, {
      q: sp.get("q") ?? "", city: sp.get("city") ?? "", category: (sp.get("category") || undefined) as never,
    }));
    return NextResponse.json({ listings });
  } catch (e) {
    return errorResponse(e);
  }
}
