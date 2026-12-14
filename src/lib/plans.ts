/**
 * TrustiHost packages (Dec 2026): £12 / £19 / £23 per listing a month. Every listing shown to guests pays the package
 * price, rooms included (a room is priced like a house). Only duplicate listings of one home cost less (DUPLICATE_PENCE).
 * AI is included in the listing price, so a room gets the same AI as a house for the same price.
 * TrustiHost packages. Change prices or contents here; everything else (website, sign-up, billing, owner dashboard) follows.
 * Prices are per home shown to guests, per month, in pence. Set against Hospitable (Dec 2026: $10 / $15 / $30 per extra
 * property on Host / Professional / Mogul, on top of a $29 / $59 / $99 base) and Hostaway (about $25–$50 per listing plus a
 * setup fee). TrustiHost has no base fee or setup fee; Pro and Complete sit a little above Hospitable's per-property rate
 * because they include cleaning, maintenance, landlord statements, bills and Host Connect.
 * Hosts keep the price they signed up at (accounts.price_pence), so changes here only affect new sign-ups.
 */
import type { PortalKey } from "./portals";

export type PlanKey = "starter" | "pro" | "complete";

export const PLANS: { key: PlanKey; name: string; pence: number; roomPence: number; tagline: string; portals: PortalKey[]; extras: string[]; buyable: boolean }[] = [
  {
    key: "starter", name: "Starter", pence: 1200, roomPence: 800, tagline: "Every calendar and booking in one place.",
    portals: ["channels", "crm", "onboarding"],
    extras: ["Airbnb, Booking.com & Vrbo sync", "Your own direct booking website", "Unlimited team members", "Email support"], buyable: true,
  },
  {
    key: "pro", name: "Pro", pence: 1900, roomPence: 1200, tagline: "Run turnovers, maintenance and pricing.",
    portals: ["channels", "crm", "onboarding", "cleaning", "maintenance", "pricing", "bills"],
    extras: ["Everything in Starter", "AI troubleshooting for guests in 27 languages", "Text alerts to your team", "Dynamic Pricing sent to Airbnb, Booking.com & Vrbo"], buyable: true,
  },
  {
    key: "complete", name: "Complete", pence: 2300, roomPence: 1500, tagline: "Everything, with AI working on every listing.",
    portals: ["channels", "crm", "onboarding", "cleaning", "maintenance", "pricing", "bills", "best", "connect", "agent", "finance", "inbox"],
    extras: ["Everything in Pro", "AI-drafted guest replies", "AI photo agent for your Airbnb listings", "Landlord statements and finance", "Priority support"], buyable: true,
  },
];

export const TRIAL_DAYS = 30;

/**
 * Listings on top of the package:
 *  - Duplicates (more listings of one home, grouped in Best Bookings and passing the same-home checks): the first listing
 *    pays the package price, each further one DUPLICATE_PENCE, whatever the package.
 *  - Rooms: each room let separately is a listing like any other and pays the package price.
 *    roomPence is the OLD per-room price, used only for hosts who were already paying it (see listingCounts in lib/billing).
 */
export const DUPLICATE_PENCE = 500;
export const ROOM_QUOTE_OVER = 50;
/** Most homes or duplicates a host can choose themselves (more: email us). */
export const SELF_SERVE_MAX = 200;
export const QUOTE_EMAIL = "hello@trustihost.com";
/** Price per room per month for a package (Pro's if unknown). */
export const roomPence = (k: string | null | undefined) => (PLANS.find((p) => p.key === k) ?? PLANS[1]).roomPence;
/** What a host pays per billing period: package price for each home, plus duplicates and rooms. */
export const billTotal = (monthlyPence: number, interval: Interval, homes: number, dups = 0, rooms = 0, roomMonthly = PLANS[1].roomPence) =>
  periodPence(monthlyPence, interval) * Math.max(1, homes) + periodPence(DUPLICATE_PENCE, interval) * dups + periodPence(roomMonthly, interval) * rooms;
/** "2 duplicates × £5.00 + 6 rooms × £12.00" for a bill breakdown ("" when there are none). */
export const extrasText = (dups: number, rooms: number, interval: Interval, roomMonthly = PLANS[1].roomPence) => [
  dups ? `${dups} duplicate${dups === 1 ? "" : "s"} × ${gbp(periodPence(DUPLICATE_PENCE, interval))}` : "",
  rooms ? `${rooms} room${rooms === 1 ? "" : "s"} × ${gbp(periodPence(roomMonthly, interval))}` : "",
].filter(Boolean).join(" + ");

/** Annual billing: pay for this many months, get 12. 10 = two months free. */
export const ANNUAL_MONTHS_PAID = 10;
export const ANNUAL_SAVING_PCT = Math.round((1 - ANNUAL_MONTHS_PAID / 12) * 100);
export type Interval = "month" | "year";
export const isInterval = (v: unknown): v is Interval => v === "month" || v === "year";
/** Price per listing for one billing period. */
export const periodPence = (monthlyPence: number, interval: Interval) => (interval === "year" ? monthlyPence * ANNUAL_MONTHS_PAID : monthlyPence);
export const planByKey = (k: string | null | undefined) => PLANS.find((p) => p.key === k) ?? null;
export const buyablePlan = (k: unknown) => PLANS.find((p) => p.key === k && p.buyable) ?? null;
export const gbp = (pence: number) => `£${(pence / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const planIncludes = (k: string | null | undefined, portal: PortalKey) => !!planByKey(k)?.portals.includes(portal);
