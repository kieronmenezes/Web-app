/**
 * Website menus: "Platform" (every TrustiHost tool, grouped) and "Solutions" (who TrustiHost is for).
 * Each tool has a page at /platform/<key>, and each audience a page at /solutions/<slug>.
 */
import { SOLUTIONS, type Solution } from "./solutions";
import type { PlanKey } from "./plans";

export const PLATFORM_GROUPS: { title: string; keys: string[] }[] = [
  { title: "Guests and reservations", keys: ["inbox", "guest-portal", "whatsapp", "crm", "connect"] },
  { title: "Distribution and operations", keys: ["channels", "direct", "maintenance", "cleaning", "inspections", "onboarding"] },
  { title: "Business", keys: ["pricing", "finance"] },
];

export const solutionByKey = (k: string): Solution | undefined => SOLUTIONS.find((s) => s.key === k);

/** The package a live tool first appears in. Coming-soon tools join packages when they're released. */
export const SOLUTION_PLAN: Record<string, PlanKey> = {
  channels: "starter", "guest-portal": "pro", maintenance: "pro", cleaning: "pro", inspections: "pro", connect: "complete",
};

/** What each tool does, shown on its page. */
export const SOLUTION_POINTS: Record<string, string[]> = {
  channels: ["Connect Airbnb, Booking.com, Vrbo, Expedia and any site with a calendar link.", "A booking on one site closes the dates everywhere else.", "One timeline for every listing, with double bookings outlined in red.", "Add direct bookings or block dates once, and every platform gets them."],
  crm: ["A profile for every guest, built from their stays.", "Notes, preferences and special dates in one place.", "Spot your repeat guests and invite them back."],
  "guest-portal": ["Guests scan the QR code in your property, with no app or account.", "They send photos, videos and a description in 27 languages.", "AI suggests safe fixes first, so small problems are solved in minutes.", "They follow the fix live, chat with your team and rate the result."],
  maintenance: ["Every report lands in one queue, with emergencies first.", "Your team gets a text and a phone call the moment a report comes in.", "Assign jobs, chat with guests and close jobs with proof of fix.", "Recurring problems are flagged per property."],
  telephone: ["An AI receptionist answers guest calls day and night.", "It handles check-in questions, directions and Wi-Fi details.", "Anything urgent is passed straight to your team."],
  whatsapp: ["Message guests on the app they already use.", "Send your team jobs and updates on WhatsApp.", "Every conversation is saved against the booking."],
  pricing: ["Nightly prices that follow demand, seasons and local events.", "Minimum stays and gap-night rules set for you.", "Price changes are sent to every booking site."],
  cleaning: ["A clean is created from every check-out, due before the next arrival.", "Room-by-room checklists with photo and video steps.", "Supplies are counted on every clean, so you know what to restock.", "Damage goes straight into the maintenance queue."],
  inspections: ["Cleaners record a video walkthrough before and after every clean.", "Proof of condition for every stay, stored with the booking.", "Settle damage disputes with the guest or platform quickly."],
  agents: ["AI that answers routine guest questions for you.", "It drafts replies, reminders and reviews.", "You decide what it handles alone and what it checks with you."],
  inbox: ["Messages from every booking site in one inbox.", "Saved replies and scheduled messages.", "See the booking next to every conversation."],
  direct: ["Your own booking website, with no platform fees.", "Live availability from your Channel Manager.", "Take card payments and deposits securely."],
  contractors: ["Send jobs to outside trades, such as plumbers and electricians.", "Get quotes, updates, photos and invoices back in one place.", "Compare contractors on speed, cost and guest ratings."],
  finance: ["Income and costs for every property.", "Owner statements produced for you each month.", "Export to your accountant in one click."],
  trustiai: ["Ask questions about your bookings, properties and team in plain English.", "It drafts guest replies, reminders and review responses.", "It spots problems early, such as tight turnovers or repeat faults."],
  onboarding: ["A step-by-step checklist for every new property.", "Wi-Fi, access codes, house rules and appliance guides collected once.", "Cleaning checklists, QR signs and team access set up for you."],
  connect: ["Double booked or can't host? Post the dates, guests and what they need.", "Trusted hosts nearby offer a home. They see the area and dates, never the guest.", "Pick the best offer and the guest is placed.", "You earn a referral fee, and have free dates? Pick up bookings other hosts pass on."],
};

export type Audience = {
  slug: string; group: "size" | "need" | "type"; name: string; short: string;
  title: string; intro: string; plan: PlanKey; helps: { key: string; text: string }[]; icon: React.ReactNode;
};

export const AUDIENCE_GROUPS: { key: Audience["group"]; title: string }[] = [
  { key: "size", title: "By business size" },
  { key: "need", title: "By need" },
  { key: "type", title: "By property type" },
];

export const AUDIENCES: Audience[] = [
  { slug: "small-hosts", group: "size", name: "Small hosts", short: "Simple, professional tools for 1 to 3 listings.",
    title: "Host like a pro, even with one listing", intro: "Stop juggling apps and calendars. TrustiHost keeps your bookings in sync and gives guests a way to reach you when something goes wrong, without you being on call all day.", plan: "pro",
    helps: [{ key: "channels", text: "List on Airbnb and Booking.com without the fear of a double booking." }, { key: "guest-portal", text: "Guests report problems with photos, and AI helps them fix the simple ones." }, { key: "cleaning", text: "Send your cleaner a checklist for every turnover." }],
    icon: <><path d="M4 11 12 4l8 7" /><path d="M6 10v10h12V10" /><path d="M10 20v-5h4v5" /></> },
  { slug: "property-managers", group: "size", name: "Property managers", short: "Run 4 to 199 listings with a growing team.",
    title: "Grow your portfolio without growing your workload", intro: "Give your team one place for every booking, clean and repair. Jobs are assigned, tracked and proven, so nothing slips through as you add properties.", plan: "complete",
    helps: [{ key: "channels", text: "One timeline for every listing across every booking site." }, { key: "maintenance", text: "A shared queue with texts and calls to your team for every report." }, { key: "cleaning", text: "Cleans created from check-outs, with video proof and stock counts." }, { key: "connect", text: "Pass on bookings you can't take and earn a referral fee." }],
    icon: <><rect x="3.5" y="9" width="7" height="11" rx="1" /><rect x="13.5" y="4" width="7" height="16" rx="1" /><path d="M6 12.5h2M6 16h2M16 7.5h2M16 11h2M16 14.5h2" /></> },
  { slug: "enterprise", group: "size", name: "Enterprise", short: "For operators with 200 or more listings.",
    title: "Built for operators at scale", intro: "Separate teams, their own web address and their own database. TrustiHost keeps large portfolios organised, with every job logged and every property's history in one place.", plan: "complete",
    helps: [{ key: "maintenance", text: "Emergencies first, with alerts to the right technician." }, { key: "inspections", text: "Video proof of condition on every turnover." }, { key: "channels", text: "Every listing kept in sync automatically every 30 minutes." }],
    icon: <><path d="M3 20h18" /><path d="M5 20V8l7-4 7 4v12" /><path d="M9 20v-4h6v4M9 10h.01M12 10h.01M15 10h.01M9 13h.01M12 13h.01M15 13h.01" /></> },
  { slug: "first-software", group: "need", name: "Your first host software", short: "What to expect when you move off spreadsheets.",
    title: "Your first step up from spreadsheets", intro: "If you're running bookings from a calendar and a group chat, TrustiHost is an easy first platform. Most hosts are set up in an afternoon, with nothing to install.", plan: "pro",
    helps: [{ key: "channels", text: "Paste in your calendar links and see every booking at once." }, { key: "cleaning", text: "Turn check-outs into cleaning jobs automatically." }, { key: "guest-portal", text: "Print a QR sign for each property and guests can reach you." }],
    icon: <><path d="M5 4h10l4 4v12H5z" /><path d="M15 4v4h4M8.5 13l2.5 2.5L16 11" /></> },
  { slug: "switching", group: "need", name: "Switching to TrustiHost", short: "Move from another platform without losing bookings.",
    title: "Switch without losing a single booking", intro: "Connect TrustiHost alongside your current tools and move over at your own pace. Link your Airbnb, Booking.com and Vrbo accounts and your listings, photos, bookings and guest messages come straight in.", plan: "complete",
    helps: [{ key: "channels", text: "Link Airbnb, Booking.com and Vrbo, or connect any calendar link." }, { key: "maintenance", text: "Your properties and team are set up in minutes." }, { key: "cleaning", text: "Apply one checklist to every property at once." }],
    icon: <><path d="M4 8h13l-3-3M20 16H7l3 3" /></> },
  { slug: "onboarding", group: "need", name: "Getting set up", short: "Up and running fast, with help when you need it.",
    title: "Go live in an afternoon", intro: "Sign up, add your listings, print your QR signs and invite your team. Monthly plans have no commitment, so you can cancel any time.", plan: "pro",
    helps: [{ key: "channels", text: "Step-by-step help to connect each booking site." }, { key: "guest-portal", text: "Ready-made QR signs for every property." }, { key: "cleaning", text: "A ready-made checklist to start from." }],
    icon: <><path d="M5 19c3-1 5-3 6-6l2 2c-3 1-5 3-6 6" /><path d="M13 15c3-3 5-7 6-11-4 1-8 3-11 6z" /><circle cx="14.5" cy="9.5" r="1.3" /></> },
  { slug: "holiday-lets", group: "type", name: "Holiday lets", short: "Cottages, villas and homes by the sea or in the hills.",
    title: "Holiday lets, looked after between every stay", intro: "Fill your calendar across every booking site and keep standards high on every changeover, even when you're miles away.", plan: "pro",
    helps: [{ key: "channels", text: "Peak weeks booked across sites with no clashes." }, { key: "inspections", text: "Video walkthroughs show the property is ready." }, { key: "guest-portal", text: "Guests sort the small things with AI help, day or night." }],
    icon: <><path d="M3 20h18" /><path d="M6 20v-7l6-5 6 5v7" /><path d="M17 4.5a2 2 0 1 0 3 0" /></> },
  { slug: "bed-and-breakfast", group: "type", name: "B&Bs and guesthouses", short: "Warm welcomes and spotless rooms, every time.",
    title: "Every room ready, every guest welcomed", intro: "Keep each room's bookings in sync, give housekeeping a checklist per room and fix problems before the next guest notices.", plan: "pro",
    helps: [{ key: "cleaning", text: "Room-by-room checklists and supply counts." }, { key: "maintenance", text: "Problems reported from the room reach you straight away." }, { key: "channels", text: "Every room's calendar on one timeline." }],
    icon: <><path d="M3 18V8M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5" /><circle cx="7" cy="11" r="1.8" /></> },
  { slug: "outdoor-stays", group: "type", name: "Glamping and outdoor stays", short: "Pods, cabins, yurts and shepherd's huts.",
    title: "Outdoor stays that run like clockwork", intro: "Short seasons mean every night counts. Keep every pod and cabin booked, and get help to guests fast when the hot tub or heating plays up.", plan: "pro",
    helps: [{ key: "channels", text: "Each unit's calendar synced across sites." }, { key: "guest-portal", text: "Guests report problems from their phone, with photos and video." }, { key: "maintenance", text: "Your team is texted and called for every report." }],
    icon: <><path d="M3 20 12 4l9 16z" /><path d="M12 4v16M9 20l3-6 3 6" /></> },
  { slug: "city-apartments", group: "type", name: "City apartments", short: "Busy turnovers in competitive markets.",
    title: "Quick turnovers for city apartments", intro: "Same-day changeovers, guests arriving late and one-night stays. TrustiHost flags tight turnovers and keeps your cleaners and technicians moving.", plan: "pro",
    helps: [{ key: "cleaning", text: "Same-day turnovers highlighted for your cleaners." }, { key: "channels", text: "Short stays synced across every site within the hour." }, { key: "connect", text: "Full on a busy weekend? Pass the booking to a host nearby." }],
    icon: <><rect x="4" y="3.5" width="9" height="17" rx="1" /><path d="M13 9h6.5v11.5H13M7 7h3M7 10.5h3M7 14h3M16 12.5h1.5M16 16h1.5" /></> },
  { slug: "aparthotels", group: "type", name: "Serviced apartments and aparthotels", short: "Many units under one roof, managed together.",
    title: "Run every unit in the building as one", intro: "Manage dozens of units under one roof, with one queue for your on-site team and one timeline for every apartment.", plan: "complete",
    helps: [{ key: "maintenance", text: "One queue for the on-site team, emergencies first." }, { key: "cleaning", text: "Housekeeping rotas built from check-outs." }, { key: "channels", text: "Every unit on one calendar, with double bookings flagged." }],
    icon: <><rect x="4.5" y="3.5" width="15" height="17" rx="1.5" /><path d="M8 7.5h2M14 7.5h2M8 11h2M14 11h2M8 14.5h2M14 14.5h2M10.5 20.5v-3h3v3" /></> },
];

export const audienceBySlug = (s: string) => AUDIENCES.find((a) => a.slug === s);
