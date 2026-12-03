/**
 * Host Connect: hosts pass bookings they can't take (duplicate listings, overbooking, too much demand) to other
 * hosts with space, without the guest or either host leaving TrustiHost. Shared by the server and the screens.
 */

export const REASONS = [
  { key: "duplicate", label: "Double booked across listings" },
  { key: "overbooked", label: "Overbooked" },
  { key: "demand", label: "More demand than homes" },
  { key: "unavailable", label: "Home unavailable (repairs, owner stay)" },
  { key: "other", label: "Something else" },
] as const;
export const reasonLabel = (k: string) => REASONS.find((r) => r.key === k)?.label ?? "Something else";

export const NEEDS = ["Pets allowed", "Parking", "Step-free access", "Cot", "Workspace", "EV charging", "Garden or outdoor space", "Lift", "Washing machine"] as const;
export const AMENITIES = ["Wi-Fi", "Self check-in", "Parking", "Pets allowed", "Kitchen", "Washing machine", "Workspace", "Garden", "Step-free access", "Lift", "EV charging", "Cot", "Air conditioning", "Hot tub"] as const;
export const TYPES = ["Studio", "Apartment", "House", "Cottage", "Room", "Serviced apartment", "Other"] as const;
export const FEES = [0, 5, 10, 15, 20] as const;

export const RULES = [
  { title: "Keep it on TrustiHost", text: "Arrange every transfer here. Don't swap phone numbers, emails or links with other hosts, or take a transfer off the platform." },
  { title: "Respect the guest", text: "Only contact a transferred guest about their stay. Don't approach guests you received, or guests of the host who passed them on, for other bookings for 12 months." },
  { title: "Describe homes honestly", text: "Offer a home of the same standard or better, at the price you quoted, and honour every stay a guest confirms." },
  { title: "Pay referral fees", text: "When you receive a booking, pay the agreed referral fee within 7 days of check-out." },
] as const;

/** Hides contact details so hosts (and guests) can't take a deal off the platform. */
const PATTERNS: RegExp[] = [
  /[\w.+-]+@[\w-]+\.[\w.-]+/gi,                                                   // emails
  /(?:https?:\/\/|www\.)\S+/gi,                                                    // links
  /\b[\w-]+\.(?:com|co\.uk|uk|net|org|io|me|app|link|ly|site|online|info|biz)\b(?:\/\S*)?/gi, // bare domains
  /(?:\+|00)?\d[\d\s().-]{8,}\d/g,                                                 // phone numbers
  /\b(?:whats\s*app|wa\.me|telegram|signal|insta(?:gram)?|snap(?:chat)?|facebook|messenger|wechat|viber)\b/gi,
  /(^|\s)@[a-z0-9_.]{3,}/gi,                                                       // @handles
];
export const HIDDEN = "[hidden by Host Connect]";
export function redact(text: string): { text: string; hidden: boolean } {
  let out = text, hidden = false;
  for (const re of PATTERNS) out = out.replace(re, (m, lead) => { hidden = true; return (typeof lead === "string" && /^\s?$/.test(lead) && m.startsWith(lead) ? lead : "") + HIDDEN; });
  return { text: out, hidden };
}

export type ListingStatus = "open" | "guest_invited" | "confirmed" | "completed" | "cancelled" | "expired";
export const LISTING_TEXT: Record<ListingStatus, string> = {
  open: "Taking offers", guest_invited: "Waiting for the guest", confirmed: "Guest confirmed", completed: "Completed", cancelled: "Cancelled", expired: "Expired",
};
export type OfferStatus = "pending" | "accepted" | "declined" | "withdrawn" | "guest_declined" | "confirmed" | "completed";
export const OFFER_TEXT: Record<OfferStatus, string> = {
  pending: "Offer sent", accepted: "Accepted: waiting for the guest", declined: "Not chosen", withdrawn: "Withdrawn", guest_declined: "Guest said no", confirmed: "Guest confirmed", completed: "Completed",
};

export const nights = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86400000));
export const money = (pence: number | null | undefined) => pence == null ? "" : "£" + (pence / 100).toLocaleString("en-GB", { minimumFractionDigits: pence % 100 ? 2 : 0, maximumFractionDigits: 2 });
export const dayLabel = (iso: string, withYear = false) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });

/* ---------- host profiles, points and reviews ---------- */

export const HOST_TYPES = ["Serviced accommodation operator", "Short-let property manager", "Holiday let host", "Rent-to-rent operator", "Aparthotel or boutique hotel", "Individual host"] as const;

/** Points hosts earn in Host Connect. Listing points are capped so the leaderboard can't be gamed. */
export const POINTS = {
  listed: { points: 10, label: "Listed a booking to pass on" },
  passed: { points: 50, label: "Passed on a booking (guest confirmed)" },
  took: { points: 50, label: "Took a booking (guest confirmed)" },
  reviewed: { points: 10, label: "Reviewed a host" },
  five_star: { points: 15, label: "Received a 5-star review" },
  cancelled: { points: 0, label: "Transfer cancelled (points returned)" },
} as const;
export type PointReason = keyof typeof POINTS;
export const LISTING_POINTS_PER_WEEK = 10;

export const LEVELS = [
  { name: "Starter", min: 0, color: "#7d8a78" },
  { name: "Bronze", min: 100, color: "#b07a45" },
  { name: "Silver", min: 300, color: "#8e9aa6" },
  { name: "Gold", min: 750, color: "#c9a85c" },
  { name: "Platinum", min: 1500, color: "#5b6bd6" },
] as const;
export function levelFor(points: number) {
  let i = 0;
  LEVELS.forEach((l, n) => { if (points >= l.min) i = n; });
  const next = LEVELS[i + 1];
  return { ...LEVELS[i], index: i, next: next ? { name: next.name, min: next.min, toGo: next.min - points } : null, progress: next ? (points - LEVELS[i].min) / (next.min - LEVELS[i].min) : 1 };
}

/** What each host rates the other on, like guests and hosts on booking sites. */
export const ASPECTS = [
  { key: "communication", label: "Communication", hint: "Quick, clear and polite" },
  { key: "accuracy", label: "As described", hint: "The booking or home was as described" },
  { key: "reliability", label: "Reliability", hint: "Honoured the stay and paid fees on time" },
] as const;
export type AspectKey = (typeof ASPECTS)[number]["key"];
/** Reviews stay hidden until both hosts have reviewed, or this many days pass, so neither can retaliate. */
export const REVIEW_BLIND_DAYS = 14;
