/**
 * TrustiHost packages. Change prices or contents here; everything else (website, sign-up, billing, owner dashboard) follows.
 * Prices are per listing shown to guests, per month, in pence. Set in line with similar tools
 * (Hostfully, Guesty Lite, Hospitable, Hostaway: roughly £10–£40 per listing a month).
 * Hosts keep the price they signed up at (accounts.price_pence), so changes here only affect new sign-ups.
 */
import type { PortalKey } from "./portals";

export type PlanKey = "starter" | "pro" | "complete";

export const PLANS: { key: PlanKey; name: string; pence: number; tagline: string; portals: PortalKey[]; extras: string[]; buyable: boolean }[] = [
  {
    key: "starter", name: "Starter", pence: 1500, tagline: "Keep every calendar in sync.",
    portals: ["channels"], extras: ["Unlimited team members", "Email support"], buyable: true,
  },
  {
    key: "pro", name: "Pro", pence: 10000, tagline: "Run your turnovers and maintenance in one place.",
    portals: ["channels", "maintenance", "cleaning"], extras: ["AI troubleshooting in 27 languages", "Text alerts to your team", "Airbnb, Booking.com & Vrbo sync", "Unlimited team members"], buyable: true,
  },
  {
    key: "complete", name: "Complete", pence: 4900, tagline: "Everything, including guest messaging.",
    portals: ["channels", "maintenance", "cleaning", "connect"], extras: ["AI troubleshooting in 27 languages", "Text alerts to your team", "Airbnb, Booking.com & Vrbo sync", "AI-drafted guest replies", "Priority support"], buyable: true,
  },
];

export const TRIAL_DAYS = 30;

/**
 * Extra listings of the same home cost less: a duplicate listing (another listing in the same Best Bookings group)
 * or a room in a building let room by room. The first listing of each home pays the package price; each extra one pays this, per month.
 */
export const EXTRA_PENCE = 1000;
/** What a host pays per billing period: package price for each home, plus the extra price for each duplicate or room. */
export const billTotal = (monthlyPence: number, interval: Interval, homes: number, extras: number) =>
  periodPence(monthlyPence, interval) * Math.max(1, homes) + periodPence(EXTRA_PENCE, interval) * extras;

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
