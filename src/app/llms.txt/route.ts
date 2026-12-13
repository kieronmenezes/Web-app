import { siteUrl, SITE_DESCRIPTION } from "@/lib/seo";
import { PLANS, DUPLICATE_PENCE, ANNUAL_MONTHS_PAID, ROOM_QUOTE_OVER, QUOTE_EMAIL } from "@/lib/plans";
import { SOLUTIONS } from "@/lib/solutions";
import { AUDIENCES } from "@/lib/site-menu";
import { POSTS } from "@/lib/blog";

/**
 * /llms.txt: a short plain-text summary of TrustiHost for AI assistants (the llms.txt convention).
 * Built from the same data as the website, so prices, tools and guides never drift out of date.
 */
export const revalidate = 3600;

const pounds = (pence: number) => `£${(pence / 100).toFixed(pence % 100 ? 2 : 0)}`;

export function GET() {
  const url = siteUrl();
  const plans = PLANS.filter((p) => p.buyable);
  const live = SOLUTIONS.filter((s) => s.live);
  const soon = SOLUTIONS.filter((s) => !s.live);

  const text = `# TrustiHost

> ${SITE_DESCRIPTION}

TrustiHost is UK-based software for short-let, holiday-let and serviced-accommodation hosts and property managers. It brings Airbnb, Booking.com, Vrbo and direct bookings into one calendar, closes booked dates on the other sites, books the clean for every check-out, gives guests a QR-code help page for problems, and sends landlords monthly statements. It works in a web browser and on iPhone.

## Pricing

Priced per listing, per month. No setup fee. Monthly plans can be cancelled any time; yearly billing charges ${ANNUAL_MONTHS_PAID} months for 12. Prices exclude VAT where it applies.

${plans.map((p) => `- ${p.name}: ${pounds(p.pence)} per property a month. Rooms let separately: ${pounds(p.roomPence)} each. ${p.tagline}`).join("\n")}
- Duplicate listings of a home already counted: ${pounds(DUPLICATE_PENCE)} each.
- More than ${ROOM_QUOTE_OVER} rooms: email ${QUOTE_EMAIL} for a quote.

Full details: ${url}/#pricing

## Available now

${live.map((s) => `- [${s.name}](${url}/platform/${s.key}): ${s.text}`).join("\n")}

## In development

${soon.map((s) => `- ${s.name}: ${s.text}`).join("\n")}

## Who it's for

${AUDIENCES.map((a) => `- [${a.name}](${url}/solutions/${a.slug}): ${a.short}`).join("\n")}

## Guides

${POSTS.map((p) => `- [${p.title}](${url}/blog/${p.slug}): ${p.description}`).join("\n")}

## Contact

- Sign up: ${url}/signup
- Book a demo: ${url}/#demo
- Email: ${QUOTE_EMAIL}
`;
  return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
