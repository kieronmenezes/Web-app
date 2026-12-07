import { platform } from "@/lib/channels-client";
export type { GuestRow } from "@/lib/crm";
export const fmtMoney = (n: number, cur: string | null) => new Intl.NumberFormat("en-GB", { style: "currency", currency: cur || "GBP", maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
export const niceDate = (d: string) => new Date(d.slice(0, 10) + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
export const channelName = (c: string) => platform(c)?.name ?? ({ airbnb: "Airbnb", booking: "Booking.com", bookingcom: "Booking.com", vrbo: "Vrbo", hostaway: "Hostaway", direct: "Direct", plumguide: "Plum Guide", repull: "Repull", website: "Website", site: "Website", manual: "Added by you" } as Record<string, string>)[c.toLowerCase()] ?? c.charAt(0).toUpperCase() + c.slice(1);

