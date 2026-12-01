/** The TrustiHost portals shown in the switcher. Only Maintenance is built so far; the others open a "coming soon" page. */
export type PortalKey = "maintenance" | "cleaning" | "connect" | "channels";

export const PORTALS: { key: PortalKey; name: string; short: string; href: string; live: boolean; blurb: string; features: string[] }[] = [
  {
    key: "maintenance", name: "Maintenance Portal", short: "Maintenance", href: "/staff", live: true,
    blurb: "Guest-reported issues, AI troubleshooting and your maintenance team's job queue.",
    features: [],
  },
  {
    key: "cleaning", name: "Cleaning Portal", short: "Cleaning", href: "/cleaning", live: false,
    blurb: "Turnover cleans scheduled automatically from your bookings, with checklists and photo proof.",
    features: [
      "A clean booked automatically for every check-out, timed before the next check-in",
      "Cleaners see their day's jobs on their phone, with the property's checklist",
      "Photo proof of each room before the next guest arrives",
      "Restock notes (toilet roll, coffee, linen) sent straight to you",
      "Damage found during a clean goes straight into the Maintenance queue",
    ],
  },
  {
    key: "connect", name: "Host Connect", short: "Host Connect", href: "/connect", live: false,
    blurb: "One inbox for guest messages, with AI-drafted replies and automatic check-in instructions.",
    features: [
      "Every guest conversation from Airbnb, Booking.com and direct bookings in one inbox",
      "AI-drafted replies in the guest's language, using each property's notes",
      "Check-in details, Wi-Fi and house rules sent automatically at the right time",
      "Review reminders after check-out",
    ],
  },
  {
    key: "channels", name: "Channel Manager", short: "Channels", href: "/channels", live: true,
    blurb: "Every listing's calendar kept in sync across Airbnb, Booking.com, Vrbo and more, with double bookings flagged.",
    features: [
      "One calendar for every listing, synced across booking sites so there are no double bookings",
      "Change prices and minimum stays once, everywhere",
      "Works alongside Hostaway, or on its own",
      "New bookings create cleaning jobs and guest messages automatically",
    ],
  },
];

export const portalForPath = (path: string) =>
  PORTALS.find((p) => p.key !== "maintenance" && (path === p.href || path.startsWith(p.href + "/"))) ?? PORTALS[0];
