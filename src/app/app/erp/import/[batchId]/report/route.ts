// The outcome of every row of an import file, as a CSV for Excel (UTF-8 with a BOM). Only the
// person who uploaded the file gets it (batchReportCsv); no cell is ever read by Excel as a formula.
import { NextResponse, type NextRequest } from "next/server";
import { withOrg, withUser, isUuid } from "@/server/kernel/db";
import { currentUser, errorResponse } from "@/server/kernel/http";
import { unauthorized } from "@/server/kernel/errors";
import { listMyOrganizations } from "@/modules/orgs/service";
import { batchReportCsv } from "@/modules/imports/service";
import { ORG_COOKIE } from "@/app/app/lib";

export async function GET(req: NextRequest, { params }: { params: Promise<{ batchId: string }> }) {
  try {
    const user = await currentUser();
    if (!user) throw unauthorized();
    const { batchId } = await params;
    if (!isUuid(batchId)) return new NextResponse(null, { status: 404 });
    const orgs = await withUser(user.id, (tx) => listMyOrganizations(tx, user.id));
    const org = orgs.find((o) => o.id === req.cookies.get(ORG_COOKIE)?.value) ?? orgs[0];
    if (!org) throw unauthorized();
    const r = await withOrg(user.id, org.id, (tx, ctx) => batchReportCsv(tx, ctx, batchId));
    return new NextResponse(r.csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="import-report.csv"; filename*=UTF-8''${encodeURIComponent(r.fileName)}`,
        "x-content-type-options": "nosniff",
        "cache-control": "private, no-store",
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
