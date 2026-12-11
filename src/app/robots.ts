import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/seo";

/** Search engines may read the public website; the app, the API and private links stay out of search results. */
const PRIVATE = [
  "/api/", "/staff", "/owner", "/landlord", "/inbox", "/channels", "/cleaning", "/bills", "/best-bookings", "/crm", "/connect",
  "/onboarding", "/onboard", "/notifications", "/reviews", "/finance", "/contractors", "/dynamic-pricing", "/trustiai", "/whatsapp",
  "/invoice/", "/report", "/reset-password", "/signup/done", "/p/", "/b/", "/i/", "/sign/", "/stay/*/booking/",
];

export default function robots(): MetadataRoute.Robots {
  const url = siteUrl();
  return { rules: [{ userAgent: "*", allow: "/", disallow: PRIVATE }], sitemap: `${url}/sitemap.xml`, host: url };
}
