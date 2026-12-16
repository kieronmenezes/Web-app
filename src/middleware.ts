import { NextResponse, type NextRequest } from "next/server";

/**
 * Inside the App Store app, sign-up, pricing and the marketing pages aren't shown (Apple only allows subscriptions
 * bought inside an app through Apple, so TrustiHost's are bought on the website). The app always starts at /app.
 */
export function middleware(req: NextRequest) {
  // API calls carry their path, so sign-in checks can tell which package feature is being used.
  if (req.nextUrl.pathname.startsWith("/api/")) {
    const h = new Headers(req.headers);
    h.set("x-th-path", req.nextUrl.pathname);
    return NextResponse.next({ request: { headers: h } });
  }
  if (!/TrustiHostApp/.test(req.headers.get("user-agent") ?? "")) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/app";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/api/:path*", "/", "/signup", "/signup/:path*", "/pricing", "/pricing/:path*", "/solutions/:path*", "/platform/:path*"] };
