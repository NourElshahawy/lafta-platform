// Serves an uploaded invoice to the people allowed to see it. The type comes
// from the file's own bytes (checked at upload), and the browser is told not
// to guess another one or run anything from it.
import { NextResponse, type NextRequest } from "next/server";
import { withOrg, withUser, isUuid } from "@/server/kernel/db";
import { currentUser, errorResponse } from "@/server/kernel/http";
import { unauthorized } from "@/server/kernel/errors";
import { listMyOrganizations } from "@/modules/orgs/service";
import { documentFile } from "@/modules/ai/documents";
import { ORG_COOKIE } from "@/app/app/lib";

export async function GET(req: NextRequest, { params }: { params: Promise<{ docId: string }> }) {
  try {
    const user = await currentUser();
    if (!user) throw unauthorized();
    const { docId } = await params;
    if (!isUuid(docId)) return new NextResponse(null, { status: 404 });
    // The company the person is working in (same rule as the pages), not simply their first one.
    const orgs = await withUser(user.id, (tx) => listMyOrganizations(tx, user.id));
    const org = orgs.find((o) => o.id === req.cookies.get(ORG_COOKIE)?.value) ?? orgs[0];
    if (!org) throw unauthorized();
    const f = await withOrg(user.id, org.id, (tx, ctx) => documentFile(tx, ctx, docId));
    return new NextResponse(new Uint8Array(f.content), {
      headers: {
        "content-type": f.mediaType,
        "content-disposition": "inline",
        "x-content-type-options": "nosniff",
        // Images are also opened directly; a sandbox would stop the browser's own PDF viewer.
        ...(f.mediaType === "application/pdf" ? {} : { "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" }),
        "cache-control": "private, max-age=300",
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
