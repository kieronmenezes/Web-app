import { PLANS } from "./plans";

/**
 * Search engine basics shared by the marketing pages: the site's public address, the wording search results show,
 * and structured data (schema.org) so Google understands TrustiHost is software with prices.
 */
export function siteUrl(): string {
  const env = process.env;
  const raw = env.SITE_URL || env.APP_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : "") || "https://trustihost.com";
  return raw.replace(/\/$/, "");
}

export const SITE_NAME = "TrustiHost";
export const SITE_TITLE = "TrustiHost | Channel Manager & Short-Let Property Management Software (UK)";
export const SITE_DESCRIPTION =
  "Channel manager and property management software for UK short-let, holiday-let and serviced-accommodation hosts. Sync Airbnb, Booking.com and Vrbo, run cleaning and maintenance, message guests and send landlord statements, from £12 per listing.";
export const KEYWORDS = [
  "channel manager", "short let software", "holiday let software", "property management software UK", "Airbnb channel manager",
  "Booking.com channel manager", "vacation rental software", "serviced accommodation software", "Airbnb management tool",
  "cleaning schedule software", "maintenance management for holiday lets", "landlord statements", "Hospitable alternative", "Hostaway alternative",
];

/** Organization, WebSite and SoftwareApplication (with package prices) for the home page. */
export function homeJsonLd() {
  const url = siteUrl();
  return [
    { "@context": "https://schema.org", "@type": "Organization", name: SITE_NAME, url, logo: `${url}/icon.png` },
    { "@context": "https://schema.org", "@type": "WebSite", name: SITE_NAME, url, inLanguage: "en-GB" },
    {
      "@context": "https://schema.org", "@type": "SoftwareApplication", name: SITE_NAME, url,
      applicationCategory: "BusinessApplication", operatingSystem: "Web, iOS",
      description: SITE_DESCRIPTION,
      offers: PLANS.filter((p) => p.buyable).map((p) => ({
        "@type": "Offer", name: p.name, price: (p.pence / 100).toFixed(2), priceCurrency: "GBP", url: `${url}/signup?plan=${p.key}`,
        priceSpecification: { "@type": "UnitPriceSpecification", price: (p.pence / 100).toFixed(2), priceCurrency: "GBP", unitText: "per listing per month" },
      })),
    },
  ];
}

/** Safe to drop into a <script type="application/ld+json">: no "</script>" can break out. */
export const ldJson = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c");
