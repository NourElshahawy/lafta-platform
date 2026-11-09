// The scheduled job: queues and sends reminders for every company that is
// due. Call it every few minutes from the host's scheduler with
// "Authorization: Bearer $CRON_SECRET".
import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { runScheduler } from "@/modules/notifications/outbox";

export const dynamic = "force-dynamic";

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && timingSafeEqual(given, want);
}

async function run(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: { code: "unauthorized", message: "bad or missing cron secret" } }, { status: 401 });
  return NextResponse.json(await runScheduler());
}

export const GET = run;
export const POST = run;
