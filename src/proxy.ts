// Passes the requested path to server components of the app frame (to return
// to the same page after switching branch). It checks nothing: access is
// decided by the pages and services.
import { NextResponse, type NextRequest } from "next/server";

export function proxy(req: NextRequest) {
  const h = new Headers(req.headers);
  h.set("x-lafta-path", req.nextUrl.pathname);
  return NextResponse.next({ request: { headers: h } });
}

export const config = { matcher: ["/app/:path*"] };
