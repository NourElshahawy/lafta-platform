// Turns route handlers into small functions: reads the session, opens the
// right transaction, and maps errors to JSON responses.
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { userForSession, type User } from "@/modules/identity/service";
import { withOrg, withUser, type Ctx, type Tx } from "./db";
import { AppError, logError, unauthorized } from "./errors";
import { RateLimitedError } from "./rate-limit";

export const SESSION_COOKIE = "lafta_session";

export function errorResponse(e: unknown): NextResponse {
  if (e instanceof RateLimitedError) {
    return NextResponse.json(
      { error: { code: e.code, message: e.message } },
      { status: 429, headers: { "Retry-After": String(e.retryAfterSec) } },
    );
  }
  if (e instanceof AppError) {
    return NextResponse.json({ error: { code: e.code, message: e.message } }, { status: e.status });
  }
  if (e instanceof ZodError) {
    return NextResponse.json(
      { error: { code: "invalid", message: "invalid input", issues: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })) } },
      { status: 400 },
    );
  }
  logError("request failed", e);
  return NextResponse.json({ error: { code: "internal", message: "something went wrong" } }, { status: 500 });
}

/**
 * Write requests must be JSON. Browsers cannot send a cross-site JSON request
 * without a CORS preflight, which this API never approves, so together with a
 * SameSite=Lax cookie this blocks cross-site request forgery.
 */
export function assertJsonWrite(req: NextRequest): void {
  if (req.method === "GET" || req.method === "HEAD") return;
  assertSameOrigin(req);
  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) {
    throw new AppError(415, "json_required", "send the request body as application/json");
  }
}

/**
 * A second guard: when the browser says which site sent a write, it must be
 * this site. Requests without an Origin header (server to server, such as the
 * scheduled jobs) are left to the other checks.
 */
export function assertSameOrigin(req: Pick<NextRequest, "headers">): void {
  const origin = req.headers.get("origin");
  if (!origin) return;
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(",")[0]!.trim().toLowerCase();
  let from = "";
  try {
    from = new URL(origin).host.toLowerCase();
  } catch {
    /* "null" or garbage: refused below */
  }
  if (!host || from !== host) throw new AppError(403, "cross_site", "this request came from another site");
}

export async function readJson(req: NextRequest): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (!text) return {};
  try {
    const v = JSON.parse(text);
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    /* fall through */
  }
  throw new AppError(400, "bad_json", "body must be a JSON object");
}

/** The signed-in user of an API request, read from the request's own cookie. */
export async function userFromRequest(req: Pick<NextRequest, "cookies">): Promise<User | null> {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return withUser(null, (tx) => userForSession(tx, token));
}

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return withUser(null, (tx) => userForSession(tx, token));
}

export function setSessionCookie(res: NextResponse, token: string): void {
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

type Params = Record<string, string>;

/** A route that needs a signed-in user but no organization. */
export function userRoute<P extends Params>(
  fn: (args: { req: NextRequest; user: User; params: P }) => Promise<unknown>,
) {
  return async (req: NextRequest, { params }: { params: Promise<P> }) => {
    try {
      assertJsonWrite(req);
      const user = await userFromRequest(req);
      if (!user) throw unauthorized();
      const result = await fn({ req, user, params: await params });
      return result instanceof NextResponse ? result : NextResponse.json(result ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/** A route inside one organization: /api/orgs/[orgId]/... */
export function orgRoute<P extends Params & { orgId: string }>(
  fn: (args: { req: NextRequest; tx: Tx; ctx: Ctx; params: P; body: Record<string, unknown> }) => Promise<unknown>,
) {
  return async (req: NextRequest, { params }: { params: Promise<P> }) => {
    try {
      assertJsonWrite(req);
      const user = await userFromRequest(req);
      if (!user) throw unauthorized();
      const p = await params;
      const body = req.method === "GET" ? {} : await readJson(req);
      const result = await withOrg(user.id, p.orgId, (tx, ctx) => fn({ req, tx, ctx, params: p, body }));
      return NextResponse.json(result ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/** A route open to anyone (sign up, sign in). */
export function publicRoute(fn: (args: { req: NextRequest }) => Promise<NextResponse>) {
  return async (req: NextRequest) => {
    try {
      assertJsonWrite(req);
      return await fn({ req });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

