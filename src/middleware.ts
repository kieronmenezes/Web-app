import { NextResponse, type NextRequest } from "next/server";

/**
 * Inside the App Store app, sign-up, pricing and the marketing pages aren't shown (Apple only allows subscriptions
 * bought inside an app through Apple, so TrustiHost's are bought on the website). The app always starts at /app.
 */
export function middleware(req: NextRequest) {
  if (!/TrustiHostApp/.test(req.headers.get("user-agent") ?? "")) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/app";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/", "/signup", "/signup/:path*", "/pricing", "/pricing/:path*", "/solutions/:path*", "/platform/:path*"] };
