/**
 * TrustiHost packages. Change prices or contents here; everything else (website, sign-up, billing, owner dashboard) follows.
 * Prices are per home shown to guests, per month, in pence. Set against Hospitable (Dec 2026: $10 / $15 / $30 per extra
 * property on Host / Professional / Mogul, on top of a $29 / $59 / $99 base) and Hostaway (about $25–$50 per listing plus a
 * setup fee). TrustiHost has no base fee or setup fee; Pro and Complete sit a little above Hospitable's per-property rate
 * because they include cleaning, maintenance, landlord statements, bills and Host Connect.
 * Hosts keep the price they signed up at (accounts.price_pence), so changes here only affect new sign-ups.
 */
import type { PortalKey } from "./portals";

export type PlanKey = "starter" | "pro" | "complete";

export const PLANS: { key: PlanKey; name: string; pence: number; tagline: string; portals: PortalKey[]; extras: string[]; buyable: boolean }[] = [
  {
    key: "starter", name: "Starter", pence: 1200, tagline: "Keep every calendar in sync.",
    portals: ["channels"], extras: ["Unlimited team members", "Email support"], buyable: true,
  },
  {
    key: "pro", name: "Pro", pence: 2000, tagline: "Run your turnovers and maintenance in one place.",
    portals: ["channels", "maintenance", "cleaning"], extras: ["AI troubleshooting in 27 languages", "Text alerts to your team", "Airbnb, Booking.com & Vrbo sync", "Unlimited team members"], buyable: true,
  },
  {
    key: "complete", name: "Complete", pence: 3200, tagline: "Everything, including guest messaging.",
    portals: ["channels", "maintenance", "cleaning", "connect"], extras: ["AI troubleshooting in 27 languages", "Text alerts to your team", "Airbnb, Booking.com & Vrbo sync", "AI-drafted guest replies", "Priority support"], buyable: true,
  },
];

export const TRIAL_DAYS = 30;

/**
 * Extra listings cost a fixed amount, whatever the package. The first listing of each home pays the package price; then
 *  - each duplicate (another listing of the same home, grouped in Best Bookings and passing the same-home checks) pays DUPLICATE_PENCE;
 *  - each extra room in a building let room by room pays ROOM_PENCE.
 * Both are below the cheapest package, so a real separate home is never cheaper to list as a duplicate or room.
 */
export const DUPLICATE_PENCE = 500;
export const ROOM_PENCE = 800;
/** What a host pays per billing period: package price for each home, plus the fixed price for each duplicate and room. */
export const billTotal = (monthlyPence: number, interval: Interval, homes: number, dups = 0, rooms = 0) =>
  periodPence(monthlyPence, interval) * Math.max(1, homes) + periodPence(DUPLICATE_PENCE, interval) * dups + periodPence(ROOM_PENCE, interval) * rooms;
/** "2 duplicates × £5.00 + 3 rooms × £8.00" for a bill breakdown ("" when there are none). */
export const extrasText = (dups: number, rooms: number, interval: Interval) => [
  dups ? `${dups} duplicate${dups === 1 ? "" : "s"} × ${gbp(periodPence(DUPLICATE_PENCE, interval))}` : "",
  rooms ? `${rooms} room${rooms === 1 ? "" : "s"} × ${gbp(periodPence(ROOM_PENCE, interval))}` : "",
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
