import { ANNUAL_MONTHS_PAID, PLANS } from "./plans";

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
  `Channel manager and property management software for UK short-let, holiday-let and serviced-accommodation hosts. Sync Airbnb, Booking.com and Vrbo, run cleaning and maintenance, message guests and send landlord statements, from £${Math.min(...PLANS.map((p) => p.pence)) / 100} per listing.`;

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

/**
 * Search-friendly headings for the feature pages: the words hosts actually type, so each page can rank for its own
 * phrase. The short product name stays as the label above the heading.
 */
export const PLATFORM_SEO: Record<string, { h1: string; title: string }> = {
  channels: { h1: "Channel manager for Airbnb, Booking.com and Vrbo", title: "Channel Manager for UK Holiday Lets: Airbnb, Booking.com & Vrbo Sync" },
  "guest-portal": { h1: "A guest portal for problems, questions and check-in help", title: "Guest Portal for Holiday Lets: QR Code Support & AI Help" },
  maintenance: { h1: "Maintenance management for holiday lets and short lets", title: "Holiday Let Maintenance Software: AI Troubleshooting & Job Queue" },
  whatsapp: { h1: "WhatsApp for holiday let guests and your team", title: "WhatsApp Guest Messaging for Short-Let Hosts" },
  cleaning: { h1: "Cleaning schedule software for holiday lets", title: "Holiday Let Cleaning Schedule Software: Turnovers, Checklists & Cleaners" },
  inspections: { h1: "Video inspections for every holiday let turnover", title: "Holiday Let Video Inspections: Before & After Turnover Walkthroughs" },
  crm: { h1: "Guest CRM for short-let hosts", title: "Guest CRM for Holiday Lets and Short Lets" },
  telephone: { h1: "An AI telephone receptionist for holiday lets", title: "AI Telephone Receptionist for Holiday Let Guests" },
  pricing: { h1: "Dynamic pricing for holiday lets", title: "Dynamic Pricing for UK Holiday Lets and Short Lets" },
  agents: { h1: "AI agents for short-let guest questions and admin", title: "AI Agents for Short-Let Hosts" },
  inbox: { h1: "One inbox for Airbnb, Booking.com and Vrbo messages", title: "Unified Inbox for Airbnb, Booking.com & Vrbo Messages" },
  direct: { h1: "A direct booking website with no platform fees", title: "Direct Booking Website for Holiday Lets" },
  contractors: { h1: "A contractor portal for holiday let repairs", title: "Contractor Portal for Holiday Let Repairs and Trades" },
  finance: { h1: "Holiday let accounting and owner statements", title: "Holiday Let Accounting & Owner Statements" },
  connect: { h1: "AI guest replies and automatic check-in messages", title: "AI Guest Messaging & Automatic Check-in Messages" },
  trustiai: { h1: "An AI assistant for short-let hosts", title: "AI Assistant for Short-Let Hosts" },
  onboarding: { h1: "Property onboarding for new holiday lets", title: "Property Onboarding for Holiday Lets and Short Lets" },
};

/** schema.org BreadcrumbList from [name, path] pairs, e.g. [["Home", "/"], ["Blog", "/blog"]]. */
export function breadcrumbLd(items: [string, string][]) {
  const url = siteUrl();
  return {
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: items.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: `${url}${path}` })),
  };
}

/** Questions answered on the home page, also marked up as FAQPage so Google and AI answers can quote them. */
export const HOME_FAQ: { q: string; a: string }[] = [
  { q: "What is a channel manager?", a: "A channel manager keeps your calendars in sync across booking sites. When a guest books on Airbnb, TrustiHost blocks the same dates on Booking.com and Vrbo, so you don't take two bookings for one night." },
  { q: "How much does TrustiHost cost?", a: `Pricing is per listing per month: ${PLANS.map((p) => `${p.name} £${p.pence % 100 ? (p.pence / 100).toFixed(2) : p.pence / 100}`).join(", ").replace(/, ([^,]*)$/, " and $1")}, excluding VAT where it applies. There is no setup fee, and paying yearly gives you ${12 - ANNUAL_MONTHS_PAID} months free.` },
  { q: "Do I have to sign a contract?", a: "No. Monthly plans have no commitment, so you can cancel at any time." },
  { q: "Which booking sites does TrustiHost work with?", a: "TrustiHost syncs Airbnb, Booking.com and Vrbo, and shows every booking on one calendar with double bookings flagged." },
  { q: "Is TrustiHost built for UK hosts?", a: "Yes. TrustiHost is made for UK short-let, holiday-let and serviced-accommodation hosts, with prices in pounds." },
  { q: "Can I switch from another platform without losing bookings?", a: "Yes. Run TrustiHost alongside your current tools and move over at your own pace. Link your Airbnb, Booking.com and Vrbo accounts, and your listings, photos, bookings and guest messages come straight in." },
  { q: "Does it handle cleaning and maintenance too?", a: "Yes. On Pro and Complete, a clean is created from every check-out with checklists and video walkthroughs, and guests can report problems by QR code so your team gets the details straight away." },
];

export function faqLd(faq: { q: string; a: string }[]) {
  return {
    "@context": "https://schema.org", "@type": "FAQPage",
    mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
}
