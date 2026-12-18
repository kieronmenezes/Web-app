/** The TrustiHost portals shown in the switcher, in order. Ones that aren't live open a "coming soon" page. */
export type PortalKey =
  | "inbox" | "maintenance" | "cleaning" | "connect" | "channels"
  | "crm" | "pricing" | "trustiai" | "finance" | "contractors" | "onboarding" | "bills" | "best" | "agent" | "va";

export const PORTALS: { key: PortalKey; name: string; short: string; href: string; live: boolean; blurb: string; features: string[] }[] = [
  {
    key: "inbox", name: "Unified Inbox", short: "Inbox", href: "/inbox", live: false,
    blurb: "Messages from Airbnb, Booking.com, Vrbo, WhatsApp and direct bookings in one inbox.",
    features: [
      "Every guest message from every booking site in one place",
      "The booking, property and guest shown next to each conversation",
      "Saved replies and scheduled messages",
      "Assign conversations to your team and see who has replied",
    ],
  },
  {
    key: "maintenance", name: "Maintenance", short: "Maintenance", href: "/staff", live: true,
    blurb: "Guest-reported issues, AI troubleshooting and your maintenance team's job queue.",
    features: [],
  },
  {
    key: "cleaning", name: "Cleaning Portal", short: "Cleaning", href: "/cleaning", live: true,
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
    key: "connect", name: "Host Connect", short: "Host Connect", href: "/connect", live: true,
    blurb: "Pass on bookings you can't host to trusted hosts with space, and fill your empty nights with theirs. Guests stay on TrustiHost.",
    features: [
      "Pass on double bookings and overflow instead of cancelling, and earn a referral fee",
      "Find bookings for dates your homes are free, and send offers in a tap",
      "Host profiles with ratings, and contact details hidden so deals stay on the platform",
      "The guest confirms the new home on TrustiHost and it lands straight in your calendar",
    ],
  },
  {
    key: "channels", name: "Channel Manager", short: "Calendar", href: "/channels", live: true,
    blurb: "Every listing's calendar kept in sync across Airbnb, Booking.com, Vrbo and more, with double bookings flagged.",
    features: [
      "One calendar for every listing, synced across booking sites so there are no double bookings",
      "Change prices and minimum stays once, everywhere",
      "Connects straight to Airbnb, Booking.com and Vrbo",
      "New bookings create cleaning jobs and guest messages automatically",
    ],
  },
  {
    key: "crm", name: "Guest CRM", short: "Guest CRM", href: "/crm", live: true,
    blurb: "Every guest's stays, preferences and history in one place.",
    features: [
      "A profile for every guest, built automatically from their bookings",
      "Notes, preferences and special dates kept with the guest",
      "Repeat guests spotted so you can invite them back",
      "Past issues and reviews shown before they arrive",
    ],
  },
  {
    key: "pricing", name: "Dynamic Pricing", short: "Dynamic Pricing", href: "/dynamic-pricing", live: true,
    blurb: "Nightly prices that follow demand, seasons and local events.",
    features: [
      "Prices set each night from demand, seasons and local events",
      "Minimum stays and gap-night rules set for you",
      "Your own floor and ceiling prices, always respected",
      "Price changes sent to every booking site through the Channel Manager",
    ],
  },
  {
    key: "agent", name: "Trusti Agent", short: "Trusti Agent", href: "/agent", live: true,
    blurb: "AI agents that do your listing admin for you, starting with putting your Airbnb photos in the order that wins bookings.",
    features: [
      "Photo Agent: the best cover photo and a room-by-room order, sent to Airbnb in one tap",
      "Captions written for every photo, and weak or duplicate shots moved to the back",
      "Nothing changes on Airbnb until you press Send",
    ],
  },
  {
    key: "trustiai", name: "TrustiAi", short: "TrustiAi", href: "/trustiai", live: false,
    blurb: "Your AI assistant for TrustiHost: ask about your bookings, properties and team, and let it handle routine admin.",
    features: [
      "Ask questions in plain English, such as \"Which properties turn over on Friday?\"",
      "Drafts guest replies, reminders and review responses",
      "Spots problems early, such as tight turnovers or repeat faults",
      "You decide what it does on its own and what it checks with you first",
    ],
  },
  {
    key: "finance", name: "Finance", short: "Finance", href: "/finance", live: true,
    blurb: "Revenue from your Best Bookings for every home, less turnover cleaning.",
    features: [
      "Revenue from every stay Best Bookings keeps, home by home",
      "A turnover clean (£90 unless you set your own) taken off after each stay",
      "Month-by-month charts for each home, with what's already booked ahead",
      "Every stay listed, so you can check the numbers",
    ],
  },
  {
    key: "contractors", name: "Contractor Portal", short: "Contractors", href: "/contractors", live: false,
    blurb: "Send jobs to outside trades and get quotes, updates and invoices back.",
    features: [
      "Send maintenance jobs to plumbers, electricians and other trades",
      "Quotes, photos, updates and invoices back in one place",
      "Contractors use their phone, with no account to set up",
      "Compare contractors on speed, cost and guest ratings",
    ],
  },
  {
    key: "onboarding", name: "Property Onboarding", short: "Onboarding", href: "/onboarding", live: true,
    blurb: "Take on properties from landlords and agents with one private link: certificates, access, bills, meters and inventory, with UK compliance tracked.",
    features: [
      "Send landlords and agents a private checklist link, no account needed",
      "Gas, electrical, EPC, fire and insurance certificates with expiry tracking",
      "Door codes, key safe and Wi-Fi collected once and kept encrypted",
      "Bill providers, handover meter readings, inventory and key contacts",
      "Approve each item, ask for changes, then add the property in one tap",
    ],
  },
  {
    key: "best", name: "Best Bookings", short: "Best Bookings", href: "/best-bookings", live: true,
    blurb: "One home listed many times? Keep the stays that earn the most and pass the overlapping ones on to other hosts.",
    features: [
      "Group duplicate listings of the same home into one listing group",
      "The best mix of stays picked for every home, with the reason for each",
      "A pass-on queue of every overlapping booking, sent to Host Connect in one tap",
      "A live timeline of each home's stays across all its listings",
    ],
  },
  {
    key: "va", name: "VA Desk", short: "VA Desk", href: "/va", live: true,
    blurb: "A ticket desk for your virtual assistants: guest messages to answer, empty dates to fill and tasks to do.",
    features: [
      "Every guest waiting for a reply becomes a ticket with a reply timer, and closes itself once answered",
      "Empty nights coming up become tickets to fill them",
      "Tasks and to-do lists with checklists, given to anyone on your team",
      "Take a ticket, set priority and due time, and keep notes on each one",
    ],
  },
  {
    key: "bills", name: "Bills", short: "Bills", href: "/bills", live: true,
    blurb: "Every property's bills in one place, month by month: green when paid, red when not, amber when something's gone wrong.",
    features: [
      "Bill providers from onboarding brought in automatically, with their online logins kept encrypted",
      "See at a glance which bills are paid, unpaid or declined this month",
      "Amounts, due dates and notes for every bill, at every property",
      "A reminder when a bill passes its due date without being paid",
    ],
  },
];

const MAINTENANCE = PORTALS.find((p) => p.key === "maintenance")!;

export const portalForPath = (path: string) =>
  PORTALS.find((p) => p.key !== "maintenance" && (path === p.href || path.startsWith(p.href + "/"))) ?? MAINTENANCE;
