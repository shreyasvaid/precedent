// Optimistic check before any page renders: requests to app pages without a
// valid signed persona cookie get a real 307 to the picker. This only checks the
// signature (no database). Role and ownership are still enforced in each page
// and server action, which is where authorization actually happens.
import { NextResponse, type NextRequest } from "next/server";
import { decodeSession, SESSION_COOKIE } from "@/lib/session-token";

export function proxy(request: NextRequest) {
  const secret = process.env.SESSION_SECRET ?? "";
  const userId = secret ? decodeSession(request.cookies.get(SESSION_COOKIE)?.value, secret) : null;
  if (userId === null) return NextResponse.redirect(new URL("/", request.url));
  return NextResponse.next();
}

export const config = {
  // Pages and the persona-protected API routes. /api/demo/reset is left out on
  // purpose: it's called with a bearer token, not a persona cookie.
  matcher: ["/assets/:path*", "/submit", "/queue", "/review/:path*", "/precedents", "/inbox", "/api/versions/:path*", "/api/export/:path*"],
};
