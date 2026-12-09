import { NextRequest, NextResponse } from "next/server";

export function middleware(request: NextRequest) {
  if (request.nextUrl.pathname === "/api/health") {
    return NextResponse.next();
  }

  const email = process.env.APP_ADMIN_EMAIL;
  const password = process.env.APP_ADMIN_PASSWORD;
  if (!email || !password) {
    return NextResponse.next();
  }

  const authorization = request.headers.get("authorization");
  if (authorization?.startsWith("Basic ")) {
    const encoded = authorization.slice("Basic ".length);
    try {
      const decoded = atob(encoded);
      const separator = decoded.indexOf(":");
      if (separator >= 0) {
        const suppliedEmail = decoded.slice(0, separator);
        const suppliedPassword = decoded.slice(separator + 1);
        if (suppliedEmail === email && suppliedPassword === password) {
          return NextResponse.next();
        }
      }
    } catch {
      // Invalid credentials fall through to the authentication challenge.
    }
  }

  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="AI Shorts Studio"' },
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
