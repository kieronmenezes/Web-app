"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { allowed, needs } from "@/lib/plan-gate";
import { PORTALS, type PortalKey } from "@/lib/portals";
import { ICONS } from "./PortalRail";
import { SECTIONS } from "@/lib/property-profile";
import { isAppMode, isInstalledWebApp, isNativeApp, startPush, stopPush } from "./app-mode";
import { disableBrowserPush, refreshBrowserPush, setIconBadge } from "./web-push";
import { api } from "./client";
import type { Me, Account, Services } from "./StaffGate";
/** Inside the App Store app (checked on the client only). */
const nativeApp = () => typeof window !== "undefined" && isNativeApp();

/* ---------- icons ---------- */
const X: Record<string, React.ReactNode> = {
  ...ICONS,
  plus: <path d="M12 5v14M5 12h14" />,
  star: <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z" />,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" /></>,
  bed: <><path d="M3 19V6M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6" /><circle cx="7" cy="11.5" r="1.8" /></>,
  properties: <><path d="M4 21V5.5L12 3v18" /><path d="M12 8.5h8V21" /><path d="M7 8h2M7 12h2M7 16h2M15 12h2M15 16h2M2.5 21h19" /></>,
  owner: <path d="M4 20h16M6 20v-6M10 20V9M14 20v-8M18 20V5" />,
  search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></>,
  team: <><circle cx="9" cy="8" r="3.2" /><path d="M3 20c.6-3.5 3-5.5 6-5.5s5.4 2 6 5.5" /><path d="M16 5a3 3 0 0 1 0 6M18 14.5c1.6.6 2.7 2.4 3 5" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>,
  billing: <><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="M3 10h18M7 15h3" /></>,
  signout: <><path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H15" /><path d="M10 16.5 5.5 12 10 7.5M5.5 12H15" /></>,
  collapse: <><path d="M4 4v16" /><path d="m13 7-5 5 5 5M8 12h12" /></>,
  expand: <><path d="M20 4v16" /><path d="m11 7 5 5-5 5M16 12H4" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  chev: <path d="m9 6 6 6-6 6" />,
  grow: <><path d="m3 17 6-6 4 4 8-8" /><path d="M15 7h6v6" /></>,
  find: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></>,
  swap: <path d="M4 8h13l-3.5-3.5M20 16H7l3.5 3.5" />,
  send: <path d="M4 12 20 4l-6 16-3-7z" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" /></>,
  queue: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  va: <><path d="M4.5 13v-1a7.5 7.5 0 0 1 15 0v1" /><rect x="3.5" y="13" width="4" height="6" rx="1.5" /><rect x="16.5" y="13" width="4" height="6" rx="1.5" /><path d="M18.5 19c0 1.5-2 2.5-5 2.5" /></>,
  bell: <><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>,
  whatsapp: <><path d="M4.2 19.8 5.3 16A8.5 8.5 0 1 1 8.4 19z" /><path d="M9.2 8.6c0 3.3 2.9 6.2 6.2 6.2l.9-1.6-1.9-.9-.8.9a4.4 4.4 0 0 1-2.8-2.8l.9-.8-.9-1.9z" /></>,
  chat: <path d="M4.5 5.5h15a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1H10l-4.5 3.5V17H4.5a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1z" />,
  phone: <><rect x="6.5" y="2.5" width="11" height="19" rx="2.5" /><path d="M11 18.5h2" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3" /></>,
  eyeoff: <><path d="M3 3l18 18" /><path d="M10.6 5.6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-3 3.7M6.4 6.9C3.9 8.6 2.5 12 2.5 12S6 18.5 12 18.5a9 9 0 0 0 4.3-1.1" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>,
  note: <><path d="M6 3.5h8l4 4v13H6z" /><path d="M14 3.5v4h4M9 12h6M9 16h4" /></>,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
  pin: <><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" /></>,
  home: <><path d="M3.5 11 12 4l8.5 7" /><path d="M5.5 9.5V20h13V9.5" /><path d="M10 20v-5.5h4V20" /></>,
  back: <path d="M15 6l-6 6 6 6" />,
  pound: <><circle cx="12" cy="12" r="9" /><path d="M14.5 8.3a2.6 2.6 0 0 0-4.6 1.7c0 2 .6 3 .6 4.3 0 1.2-.8 2-1.8 2.2h6.3M8.7 12.5h4.6" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  percent: <><circle cx="12" cy="12" r="9" /><path d="m9 15 6-6" /><circle cx="9.3" cy="9.3" r=".9" /><circle cx="14.7" cy="14.7" r=".9" /></>,
  book: <><path d="M3.5 5.5h6A2.5 2.5 0 0 1 12 8v12a2 2 0 0 0-2-2H3.5z" /><path d="M20.5 5.5h-6A2.5 2.5 0 0 0 12 8v12a2 2 0 0 1 2-2h6.5z" /></>,
  shield: <><path d="M12 3 4.5 6v5.5c0 4.5 3.2 8 7.5 9.5 4.3-1.5 7.5-5 7.5-9.5V6z" /><path d="m9 12 2 2 4-4" /></>,
  heart: <path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z" />,
  check: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="m8.5 12 2.5 2.5 4.5-5" /></>,
  qr: <><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><path d="M14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2" /></>,
};
/** Booking sites get a small coloured badge with their first letter, so they're easy to tell apart at a glance. */
const SITE_IC: Record<string, [string, string]> = { airbnb: ["#ff385c", "A"], booking: ["#1a5fd6", "B"], vrbo: ["#1c2f6b", "V"], direct: ["#b8913f", "D"], other: ["#7a6a9b", "+"] };
export const Ic = ({ n, s = 20 }: { n: string; s?: number }) => n.startsWith("site-") ? (
  <svg viewBox="0 0 24 24" width={s} height={s} aria-hidden="true"><rect x="2.5" y="2.5" width="19" height="19" rx="6" fill={SITE_IC[n.slice(5)]?.[0] ?? "#7a6a9b"} />
    <text x="12" y="16.4" textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff" fontFamily="system-ui, sans-serif">{SITE_IC[n.slice(5)]?.[1] ?? "?"}</text></svg>
) : (
  <svg viewBox="0 0 24 24" width={s} height={s} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{X[n]}</svg>
);

/* ---------- what's in the menu ---------- */
export type Item = { href: string; label: string; icon: string; badge?: string; n?: number; soon?: boolean; locked?: string; match?: (path: string, q: URLSearchParams) => boolean; children?: Item[]; keepType?: boolean;
  /** Only shown when this count (from /api/staff/counts) is above zero. */
  needs?: string };
export type SubGroup = { title?: string; items: Item[] };
type Sub = { title: string; action?: { href: string; icon: string; label: string }; groups: SubGroup[] };

/** Lets a page add its own groups (e.g. a list of towns) to the section menu on the left. */
const ExtraCtx = createContext<(g: SubGroup[]) => void>(() => {});
export function useSubGroups(groups: SubGroup[], key: string) {
  const set = useContext(ExtraCtx);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { set(groups); return () => set([]); }, [key, set]);
}

const portal = (k: PortalKey) => PORTALS.find((p) => p.key === k)!;
const GATED = new Set<PortalKey>(["maintenance", "cleaning", "pricing", "bills", "va", "best", "connect", "agent", "finance"]);
const starts = (...prefixes: string[]) => (p: string) => prefixes.some((x) => p === x || p.startsWith(x + "/"));

function mainItems(me: Me, services: Services, plan: string | null = null): { items: Item[]; soon: Item[] } {
  if (me.maintenance_only) return { items: [
    { href: "/staff", label: me.own_jobs_only ? "My jobs" : "Jobs", icon: "maintenance", badge: "maintenance", match: (p) => p === "/staff" },
    { href: "/notifications", label: "Notifications", icon: "bell", badge: "alerts", match: starts("/notifications") },
    { href: "/staff/account", label: "My account", icon: "user", match: starts("/staff/account") },
  ], soon: [] };
  if (me.cleaning_only) return { items: [
    { href: "/cleaning", label: "My cleans", icon: "cleaning", match: (p) => p === "/cleaning" || (p.startsWith("/cleaning/") && !starts("/cleaning/account", "/cleaning/messages", "/cleaning/invoices")(p)) },
    { href: "/cleaning/messages", label: "Messages", icon: "chat", badge: "crew", match: starts("/cleaning/messages") },
    { href: "/cleaning/invoices", label: "Invoices", icon: "note", match: starts("/cleaning/invoices") },
    { href: "/notifications", label: "Notifications", icon: "bell", badge: "alerts", match: starts("/notifications") },
    { href: "/cleaning/account", label: "My account", icon: "user", match: starts("/cleaning/account") },
  ], soon: [] };
  const live = (k: PortalKey) => portal(k).live || (k === "inbox" && !!services.inbox);
  // Features outside the host's package stay in the menu with the package that includes them.
  const lockOf = (k: PortalKey) => (!me.is_owner && GATED.has(k) && !allowed(plan, k) ? needs(k) : undefined);
  const p = (k: PortalKey, extra: Partial<Item> = {}): Item => ({ href: portal(k).href, label: portal(k).short, icon: k, soon: !live(k), locked: lockOf(k), match: starts(portal(k).href), ...extra });
  const items: Item[] = [
    { href: "/home", label: "Home", icon: "home", match: (x) => x === "/home" },
    // Inbox opens into its message sources: WhatsApp and the Channel Manager (Airbnb, Booking.com, Vrbo through Repull).
    { href: "/inbox", label: "Inbox", icon: "inbox", match: starts("/inbox", "/whatsapp", "/reviews"), children: inboxItems(me, services) },
    // Listings opens into whole homes (Properties) and hotel-style Rooms. Both live on the same page, filtered by ?type=.
    { href: "/staff/properties", label: "Listings", icon: "properties", match: starts("/staff/properties"), children: listingItems() },
    ...(me.is_admin ? [{ href: "/staff/website", label: "Booking website", icon: "globe", match: starts("/staff/website") }] : []),
    ...(me.is_admin ? [{ href: "/staff/landlords", label: "Landlords", icon: "owner", match: starts("/staff/landlords") }] : []),
    p("channels"),
    // Operations: the day-to-day running of the homes in one place.
    { href: "/staff", label: "Operations", icon: "maintenance", match: (x) => [p("va"), p("maintenance"), p("cleaning")].some((c) => c.match?.(x, new URLSearchParams())) || x === "/staff" || starts("/staff/guest")(x),
      children: [p("va", { badge: "va" }), p("cleaning", { badge: "crew" }), p("maintenance", { badge: "maintenance", match: (x) => x === "/staff" || starts("/staff/guest")(x) })] },
    // Airbnb, Booking.com and Vrbo (through Repull) and WhatsApp: keys, linked accounts and what's syncing.
    ...(me.is_admin ? [{ href: "/staff/integrations", label: "Integrations", icon: "link", match: starts("/staff/integrations") }] : []),
    // Best Bookings: which overlapping stays to keep across duplicate listings. Money decisions, so admins only.
    ...(me.is_admin ? [p("best")] : []),
    // Money: Finance (revenue per home less cleaning) and Bills (amounts and supplier logins). Admins only.
    ...(me.is_admin ? [{ href: portal("finance").href, label: "Money", icon: "pound", match: (x: string) => starts(portal("finance").href, portal("bills").href)(x),
      children: [p("finance"), p("bills", { badge: "bills" })] }] : []),
    p("onboarding"),
    // Dynamic Pricing changes what guests pay, so only admins see it.
    ...(me.is_admin ? [p("pricing")] : []),
    // Trusti Agent changes listings on Airbnb, so only admins see it.
    ...(me.is_admin ? [p("agent")] : []),
  ];
  const order: PortalKey[] = ["inbox", "channels", "va", "maintenance", "cleaning", "connect", "best", "finance", "onboarding", "bills", "pricing", "agent"];
  // Other portals join the main list once they're live; until then they sit under "Coming soon".
  const rest = PORTALS.filter((x) => !order.includes(x.key)).map((x) => p(x.key, { label: x.name.replace(" Portal", "") }));
  return { items: [...items, ...rest.filter((i) => !i.soon)], soon: rest.filter((i) => i.soon) };
}

function listingItems(): Item[] {
  const isRooms = (p: string, q: URLSearchParams) => p === "/staff/properties" && q.get("type") === "rooms";
  return [
    { href: "/staff/properties", label: "Properties", icon: "home", match: (p, q) => p === "/staff/properties" && !isRooms(p, q) && q.get("type") !== "all" },
    { href: "/staff/properties?type=rooms", label: "Rooms", icon: "bed", match: isRooms },
  ];
}

/** The Channel Manager Inbox, split by booking site. Each opens /inbox?site=... */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function siteItems(services: Services): Item[] {
  const site = (k: string | null): Item["match"] => (p, q) => p === "/inbox" && (q.get("site") ?? null) === k;
  const off = !services.inbox;
  return [
    { href: "/inbox", label: "All conversations", icon: "inbox", soon: off, match: site(null) },
    { href: "/inbox?site=airbnb", label: "Airbnb", icon: "site-airbnb", badge: "inbox_airbnb", soon: off, match: site("airbnb") },
    { href: "/inbox?site=booking", label: "Booking.com", icon: "site-booking", badge: "inbox_booking", soon: off, match: site("booking") },
    { href: "/inbox?site=vrbo", label: "Vrbo", icon: "site-vrbo", badge: "inbox_vrbo", soon: off, match: site("vrbo") },
    { href: "/inbox?site=direct", label: "Direct bookings", icon: "site-direct", badge: "inbox_direct", soon: off, match: site("direct") },
    { href: "/inbox?site=other", label: "Other sites", icon: "site-other", badge: "inbox_other", soon: off, match: site("other"), needs: "inbox_has_other" },
  ];
}

function inboxItems(me: Me, services: Services, nested = true): Item[] {
  return [
    ...(services.whatsapp || me.is_admin ? [{ href: "/whatsapp", label: "WhatsApp Messages", icon: "whatsapp", badge: "whatsapp", match: starts("/whatsapp") }] : []),
    { href: "/inbox", label: "Unified Inbox", icon: "channels", badge: "inbox", soon: !services.inbox, match: starts("/inbox") },
    { href: "/reviews", label: "Reviews", icon: "star", badge: "reviews", soon: !services.inbox, match: starts("/reviews") },
  ];
}

function subPanel(path: string, me: Me, services: Services): Sub | null {
  if (me.cleaning_only || me.maintenance_only) return null;
  const home = path.match(/^\/staff\/properties\/([0-9a-f-]{36})$/i);
  if (home) {
    const sec = (k: string): Item["match"] => (_p, q) => (q.get("s") ?? "overview") === k;
    return {
      title: "This listing",
      groups: [
        { items: [{ href: "/staff/properties?type=all", label: "All listings", icon: "back", match: () => false }] },
        { items: SECTIONS.map((x) => ({ href: `${path}?s=${x.key}`, label: x.label, icon: x.icon, match: sec(x.key) })) },
      ],
    };
  }
  if (path === "/staff/properties") {
    const show = (v: string): Item["match"] => (_p, q) => (q.get("show") ?? "all") === v && !q.get("town") && !q.get("building");
    const type = (t: string): Item["match"] => (_p, q) => (q.get("type") ?? "") === t;
    return {
      title: "Listings",
      action: { href: "/staff/settings", icon: "settings", label: "Settings" },
      groups: [
        { items: [
          { href: "/staff/properties", label: "Properties", icon: "home", match: type("") },
          { href: "/staff/properties?type=rooms", label: "Rooms", icon: "bed", match: type("rooms") },
          { href: "/staff/properties?type=all", label: "All listings", icon: "properties", match: type("all") },
        ] },
        { title: "Show", items: [
          { href: "/staff/properties", label: "Everything", icon: "properties", match: show("all"), keepType: true },
          { href: "/staff/properties?show=live", label: "Shown to guests", icon: "eye", match: show("live"), keepType: true },
          { href: "/staff/properties?show=hidden", label: "Hidden from guests", icon: "eyeoff", match: show("hidden"), keepType: true },
          { href: "/staff/properties?show=notes", label: "Needs notes", icon: "note", match: show("notes"), keepType: true },
          { href: "/staff/properties?show=unlinked", label: "No booking sites linked", icon: "link", match: show("unlinked"), keepType: true },
        ] },
      ],
    };
  }
  if (starts("/inbox", "/whatsapp", "/reviews")(path)) return { title: "Inbox", groups: [
    { items: inboxItems(me, services, false) },
  ] };
  if (starts("/cleaning")(path)) return {
    title: "Cleaning",
    groups: [
      { items: [
        { href: "/cleaning", label: me.is_admin ? "Cleaning board" : "My cleans", icon: "cleaning", match: (p) => p === "/cleaning" || /^\/cleaning\/[0-9a-f-]{36}$/i.test(p) },
        { href: "/cleaning/messages", label: "Messages", icon: "chat", badge: "crew", match: starts("/cleaning/messages") },
        ...(me.is_admin ? [{ href: "/cleaning/invoices", label: "Invoices", icon: "note", badge: "invoices", match: starts("/cleaning/invoices") }] : []),
      ] },
      ...(me.is_admin ? [{ title: "Set up", items: [
        { href: "/cleaning/team", label: "Cleaning team", icon: "team" },
        { href: "/cleaning/setup", label: "Checklists & supplies", icon: "check" },
      ] }] : []),
    ],
  };
  if (path === "/staff" || path === "/staff/guest") return {
    title: "Maintenance",
    groups: [
      { title: "Jobs", items: [{ href: "/staff", label: "Team queue", icon: "queue" }, { href: "/staff/guest", label: "Guest maintenance view", icon: "phone" }] },
      { title: "Set up", items: [{ href: "/staff/properties", label: "Listings & QR codes", icon: "qr" }] },
    ],
  };
  if (starts("/staff/profile", "/staff/team", "/staff/settings", "/staff/billing")(path)) return {
    title: "Account",
    groups: [{ items: [
      ...(me.is_admin ? [{ href: "/staff/profile", label: "Your profile", icon: "user" }] : []),
      { href: "/staff/team", label: "Team", icon: "team" },
      { href: "/staff/settings", label: "Settings", icon: "settings" },
      ...(me.is_admin && !me.is_owner && !nativeApp() ? [{ href: "/staff/billing", label: "Billing", icon: "billing" }] : []),
    ] }],
  };
  if (path === "/best-bookings" && me.is_admin) {
    const view = (v: string): Item["match"] => (_p, q) => (q.get("view") ?? (q.get("home") ? "home" : "overview")) === v && !q.get("new");
    return {
      title: "Best Bookings",
      groups: [
        { title: "Planner", items: [
          { href: "/best-bookings", label: "Overview", icon: "grow", match: view("overview") },
          { href: "/best-bookings?view=pass", label: "Pass-on queue", icon: "swap", match: view("pass") },
          { href: "/best-bookings?view=groups", label: "Listing groups", icon: "properties", match: view("groups") },
          { href: "/best-bookings?view=groups&new=1", label: "New listing group", icon: "plus", match: (_p, q) => q.get("new") === "1" },
        ] },
        { title: "Also", items: [
          { href: "/connect?tab=pass", label: "Passed-on bookings", icon: "send" },
          { href: "/channels", label: "Calendar", icon: "calendar" },
        ] },
      ],
    };
  }
  if (path === "/connect" && me.is_admin) {
    const tab = (t: string): Item["match"] => (p, q) => p === "/connect" && (q.get("tab") ?? "find") === t;
    return {
      title: "Host Connect",
      groups: [
        { title: "Bookings", items: [
          { href: "/connect?tab=find", label: "Find bookings", icon: "find", match: tab("find") },
          { href: "/best-bookings", label: "Best bookings", icon: "grow", match: (p) => p === "/best-bookings" },
          { href: "/connect?tab=pass", label: "Pass on a booking", icon: "swap", match: (p, q) => p === "/connect" && (q.get("tab") ?? "find") === "pass", badge: "connect" },
          { href: "/connect?tab=offers", label: "My offers", icon: "send", match: tab("offers") },
        ] },
        { title: "You", items: [{ href: "/connect?tab=profile", label: "Profile", icon: "user", match: tab("profile") }] },
      ],
    };
  }
  return null;
}

type Mini = { name: string; photo: string | null; points: number; level: string } | null;

/* ---------- the shell ---------- */
export default function AppShell({ me, account, services, onSignOut, children }: { me: Me; account: Account; services: Services; onSignOut: () => void; children: React.ReactNode }) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [search, setSearch] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [mini, setMini] = useState<Mini>(null);
  useEffect(() => {
    if (me.cleaning_only || me.maintenance_only) return;
    const load = () => api<{ profile: Mini }>("/api/connect/profile/mini").then((r) => setMini(r.profile)).catch(() => {});
    load(); window.addEventListener("th:profile", load); return () => window.removeEventListener("th:profile", load);
  }, [me.cleaning_only, me.maintenance_only]);
  useEffect(() => { try { setCollapsed(localStorage.getItem("th_menu") === "icons"); } catch { /* private mode */ } }, []);
  const toggle = () => setCollapsed((c) => { try { localStorage.setItem("th_menu", c ? "full" : "icons"); } catch { /* ignore */ } return !c; });
  useEffect(() => { setDrawer(false); }, [path]);
  useEffect(() => {
    const load = () => api<Record<string, number>>("/api/staff/counts").then((c) => { setCounts(c); if (isInstalledWebApp()) setIconBadge(c.alerts ?? 0); }).catch(() => {});
    load(); const t = setInterval(load, 30000);
    window.addEventListener("th:counts", load);
    return () => { clearInterval(t); window.removeEventListener("th:counts", load); };
  }, [path]);
  // Inside the iPhone app: tabs along the bottom instead of the side menu, and phone notifications.
  const router = useRouter();
  const [app, setApp] = useState(false);
  const [native, setNative] = useState(false);
  useEffect(() => { setNative(isNativeApp()); }, []);
  const hostApp = native && me.is_admin && !me.cleaning_only && !me.maintenance_only;
  // Hosts get the full portal (top bar + menu) in the iPhone app; cleaners and maintenance get the simple tabs.
  useEffect(() => { setApp(isAppMode() && !(me.is_admin && !me.cleaning_only && !me.maintenance_only)); }, [me.is_admin, me.cleaning_only, me.maintenance_only]);
  useEffect(() => { if (isNativeApp()) startPush((u) => router.push(u)); }, [router]);
  useEffect(() => { refreshBrowserPush(); }, []);
  const signOut = async () => { await stopPush(); await disableBrowserPush(); onSignOut(); };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearch((s) => !s); }
      if (e.key === "Escape") setDrawer(false);
    };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, []);
  // There's no bar across the top on wide screens any more; tell sticky elements where the top is.
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 899px)");
    const set = () => document.documentElement.style.setProperty("--top-h", mq.matches ? (nativeApp() ? "calc(44px + max(env(safe-area-inset-top) - 8px, 0px))" : "58px") : "0px");
    set(); mq.addEventListener("change", set);
    return () => { mq.removeEventListener("change", set); document.documentElement.style.removeProperty("--top-h"); };
  }, []);
  const { items, soon } = useMemo(() => mainItems(me, services, account.plan), [me, services, account.plan]);
  const [extra, setExtra] = useState<SubGroup[]>([]);
  const base = subPanel(path, me, services);
  const sub = base && extra.length ? { ...base, groups: [...base.groups, ...extra] } : base;
  const all = useMemo(() => {
    const extra: Item[] = me.cleaning_only || me.maintenance_only ? [] : [
      ...(me.is_owner && me.is_admin ? [{ href: "/owner", label: "Owner Portal", icon: "owner" }] : []),
      ...(me.is_admin ? [{ href: "/staff/profile", label: "Your profile, points and reviews", icon: "user" }] : []),
      { href: "/staff", label: "Team queue", icon: "queue" }, { href: "/staff/guest", label: "Guest maintenance view", icon: "phone" },
      { href: "/staff/team", label: "Team", icon: "team" }, { href: "/staff/settings", label: "Settings", icon: "settings" },
      ...(me.is_admin && !me.is_owner && !nativeApp() ? [{ href: "/staff/billing", label: "Billing", icon: "billing" }] : []),
      ...(me.is_admin ? [{ href: "/connect?tab=pass", label: "Pass on a booking", icon: "swap" }, { href: "/connect?tab=find", label: "Find bookings", icon: "find" }] : []),
    ];
    const seen = new Set<string>();
    return [...items.flatMap(function flat(i: Item): Item[] { return i.children ? i.children.flatMap(flat) : [i]; }), ...extra, ...soon].filter((i) => !seen.has(i.href) && seen.add(i.href));
  }, [items, soon, me]);

  return (
    <div className={`as${collapsed ? " collapsed" : ""}${sub && !app ? " has-sub" : ""}${drawer ? " drawer" : ""}${app ? " as-app" : ""}${native ? " as-native" : ""}${hostApp ? " as-hostapp" : ""}`}>
      <header className="as-mtop">
        <button className="as-ibtn" onClick={() => setDrawer(true)} aria-label="Open menu"><Ic n="menu" s={22} /></button>
        <Link href={me.cleaning_only ? "/cleaning" : me.maintenance_only || (me.is_cleaner && !me.is_admin) ? "/staff" : "/home"} className="as-mlogo">{/* eslint-disable-next-line @next/next/no-img-element */}<img src="/logo-onbrand.png" alt="TrustiHost" width={133} height={24} /></Link>
        <span className="as-mtop-r">
          <Link className="as-ibtn as-bell" href="/notifications" aria-label={`Notifications${counts.alerts ? `, ${counts.alerts} new` : ""}`}><Ic n="bell" s={21} />{counts.alerts ? <em>{counts.alerts > 99 ? "99+" : counts.alerts}</em> : null}</Link>
          <button className="as-ibtn" onClick={() => setSearch(true)} aria-label="Search"><Ic n="search" s={20} /></button>
        </span>
      </header>
      <div className="as-scrim" onClick={() => setDrawer(false)} aria-hidden="true" />
      <aside className="as-side" aria-label="TrustiHost menu">
        <div className="as-head">
          <Link href={me.cleaning_only ? "/cleaning" : me.maintenance_only || (me.is_cleaner && !me.is_admin) ? "/staff" : "/home"} className="as-logo" title="TrustiHost home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-ink.png" alt="TrustiHost" width={150} height={27} /><span className="as-mark" aria-hidden="true">T</span>
          </Link>
          <button className="as-ibtn as-collapse" onClick={toggle} aria-label={collapsed ? "Expand menu" : "Collapse menu"} title={collapsed ? "Expand menu" : "Collapse menu"}><Ic n={collapsed ? "expand" : "collapse"} /></button>
          <button className="as-ibtn as-close" onClick={() => setDrawer(false)} aria-label="Close menu"><Ic n="close" /></button>
        </div>
        <button className="as-search" onClick={() => setSearch(true)} title="Search (Ctrl K)"><Ic n="search" /><span>Search</span><kbd>Ctrl K</kbd></button>
        <Highlight me={me} account={account} path={path} />
        {!me.cleaning_only && !me.maintenance_only && <Link href={portal("connect").href} className="as-hl as-hl-connect" aria-current={starts(portal("connect").href)(path) ? "page" : undefined} title="Host Connect: pass on bookings you can't take and earn from them">
          <span className="as-ico"><Ic n="connect" /></span>
          <span className="as-label">Host Connect<small>Pass bookings on, earn more</small></span>
          {counts.connect ? <em className="as-count">{counts.connect > 99 ? "99+" : counts.connect}</em> : null}
        </Link>}
        <nav className="as-nav">
          {items.map((i) => i.children ? <NavGroup key={i.href} i={i} path={path} counts={counts} /> : <NavLink key={i.href} i={i} path={path} count={i.badge ? counts[i.badge] : undefined} />)}
          {soon.length > 0 && <SoonGroup items={soon} path={path} />}
        </nav>
        <Foot me={me} account={account} path={path} mini={mini} onSignOut={signOut} alerts={counts.alerts ?? 0} />
      </aside>
      {sub && !app && <Suspense fallback={<aside className="as-sub" />}><SubPanel sub={sub} path={path} counts={counts} /></Suspense>}
      <div className="as-main"><ExtraCtx.Provider value={setExtra}>{children}</ExtraCtx.Provider></div>
      {app && <AppTabs me={me} path={path} counts={counts} />}
      {hostApp && <HostTabs path={path} counts={counts} openMenu={() => setDrawer(true)} />}
      {search && <Search items={all} close={() => setSearch(false)} />}
    </div>
  );
}

/** Hosts in the iPhone app: the main places along the bottom, with the full menu one tap away. */
function HostTabs({ path, counts, openMenu }: { path: string; counts: Record<string, number>; openMenu: () => void }) {
  const tabs: Item[] = [
    { href: "/home", label: "Home", icon: "home", match: (p) => p === "/home" },
    { href: "/inbox", label: "Inbox", icon: "inbox", badge: "inbox", match: starts("/inbox", "/whatsapp") },
    { href: "/channels", label: "Calendar", icon: "calendar", match: starts("/channels") },
    { href: "/cleaning", label: "Cleaning", icon: "cleaning", match: starts("/cleaning") },
  ];
  return (
    <nav className="as-tabs as-htabs" aria-label="App menu">
      {tabs.map((t) => {
        const on = t.match!(path, new URLSearchParams()); const n = t.badge ? counts[t.badge] : 0;
        return <Link key={t.href} href={t.href} className={on ? "on" : ""} aria-current={on ? "page" : undefined}>
          <span className="as-tab-ic"><Ic n={t.icon} s={24} />{n ? <em>{n > 99 ? "99+" : n}</em> : null}</span>{t.label}
        </Link>;
      })}
      <button type="button" onClick={openMenu}><span className="as-tab-ic"><Ic n="menu" s={24} /></span>Menu</button>
    </nav>
  );
}

/** The bar along the bottom of the iPhone app. Cleaners and hosts get different tabs. */
function AppTabs({ me, path, counts }: { me: Me; path: string; counts: Record<string, number> }) {
  const host = me.is_admin && !me.cleaning_only;
  const tabs: Item[] = me.maintenance_only ? [
    { href: "/staff", label: me.own_jobs_only ? "My jobs" : "Jobs", icon: "maintenance", badge: "maintenance", match: (p) => p === "/staff" },
    { href: "/notifications", label: "Alerts", icon: "bell", badge: "alerts", match: starts("/notifications") },
    { href: "/staff/account", label: "Account", icon: "user", match: starts("/staff/account") },
  ] : [
    { href: "/cleaning", label: host ? "Cleans" : "My cleans", icon: "cleaning", match: (p) => p === "/cleaning" || /^\/cleaning\/[0-9a-f-]{36}$/i.test(p) },
    { href: "/cleaning/messages", label: "Messages", icon: "chat", badge: "crew", match: starts("/cleaning/messages") },
    ...(host ? [{ href: "/cleaning/team", label: "Team", icon: "team", match: starts("/cleaning/team") }] : [{ href: "/cleaning/invoices", label: "Invoices", icon: "note", match: starts("/cleaning/invoices") }]),
    { href: "/notifications", label: "Alerts", icon: "bell", badge: "alerts", match: starts("/notifications") },
    { href: "/cleaning/account", label: "Account", icon: "user", match: starts("/cleaning/account") },
  ];
  return (
    <nav className="as-tabs" aria-label="App menu">
      {tabs.map((t) => {
        const on = t.match!(path, new URLSearchParams()); const n = t.badge ? counts[t.badge] : 0;
        return <Link key={t.href} href={t.href} className={on ? "on" : ""} aria-current={on ? "page" : undefined}>
          <span className="as-tab-ic"><Ic n={t.icon} s={24} />{n ? <em>{n > 99 ? "99+" : n}</em> : null}</span>{t.label}
        </Link>;
      })}
    </nav>
  );
}

function NavLink({ i, path, count, q, n }: { i: Item; path: string; count?: number; q?: URLSearchParams; n?: number }) {
  const on = i.match ? i.match(path, q ?? new URLSearchParams()) : path === i.href;
  return (
    <Link href={i.href} className="as-link" aria-current={on ? "page" : undefined} title={i.label}>
      <span className="as-ico"><Ic n={i.icon} />{count ? <b className="as-dot">{count > 99 ? "99+" : count}</b> : null}</span>
      <span className="as-label">{i.label}</span>
      {i.soon && <em className="as-pill">Soon</em>}
      {i.locked && !i.soon && <em className="as-pill as-lock" title={`Included in ${i.locked}`}>{i.locked}</em>}
      {count ? <b className="as-count">{count > 99 ? "99+" : count}</b> : n !== undefined ? <span className="as-n">{n}</span> : null}
    </Link>
  );
}

/** A menu item that opens into a short list (e.g. Inbox → WhatsApp Messages, Channel Manager Inbox). */
function NavGroup(props: { i: Item; path: string; counts: Record<string, number> }) {
  return <Suspense fallback={<NavGroupIn {...props} q={EMPTY_Q} />}><NavGroupQ {...props} /></Suspense>;
}
const EMPTY_Q = new URLSearchParams();
function NavGroupQ(props: { i: Item; path: string; counts: Record<string, number> }) {
  const sq = useSearchParams();
  const q = useMemo(() => new URLSearchParams(sq?.toString() ?? ""), [sq]);
  return <NavGroupIn {...props} q={q} />;
}
function NavGroupIn({ i, path, counts, q, nested = false }: { i: Item; path: string; counts: Record<string, number>; q: URLSearchParams; nested?: boolean }) {
  const kids = (i.children ?? []).filter((k) => !k.needs || (counts[k.needs] ?? 0) > 0);
  const inside = kids.some((k) => k.match?.(path, q)) || !!i.match?.(path, q);
  const key = `th_menu_${i.label.toLowerCase()}`;
  const [open, setOpen] = useState(inside);
  useEffect(() => { if (inside) setOpen(true); else try { if (localStorage.getItem(key) === "1") setOpen(true); } catch { /* private mode */ } }, [inside, key]);
  const flip = () => setOpen((o) => { try { localStorage.setItem(key, o ? "0" : "1"); } catch { /* ignore */ } return !o; });
  // A group with its own count (e.g. Channel Manager Inbox) shows that; otherwise it adds up what's inside.
  const total = i.badge && !i.soon ? counts[i.badge] ?? 0 : kids.reduce((n, k) => n + (k.badge && !k.soon ? counts[k.badge] ?? 0 : 0), 0);
  return (
    <div className={`as-group${open ? " open" : ""}${nested ? " as-nested" : ""}`}>
      <button className="as-link" onClick={flip} aria-expanded={open} title={i.label} aria-current={inside && (!open || !kids.some((k) => k.match?.(path, q))) ? "page" : undefined}>
        <span className="as-ico"><Ic n={i.icon} />{total && !open ? <b className="as-dot">{total > 99 ? "99+" : total}</b> : null}</span>
        <span className="as-label">{i.label}</span>
        {total && !open ? <b className="as-count">{total > 99 ? "99+" : total}</b> : null}
        <span className="as-chev"><Ic n="chev" s={16} /></span>
      </button>
      {open && <div className="as-group-items">{kids.map((k) => k.children
        ? <NavGroupIn key={k.href} i={k} path={path} counts={counts} q={q} nested />
        : <NavLink key={k.href} i={k} path={path} q={q} count={k.badge && !k.soon ? counts[k.badge] : undefined} />)}</div>}
    </div>
  );
}

function SoonGroup({ items, path }: { items: Item[]; path: string }) {
  const inside = items.some((i) => i.match?.(path, new URLSearchParams()));
  const [open, setOpen] = useState(inside);
  return (
    <div className={`as-group${open ? " open" : ""}`}>
      <button className="as-link" onClick={() => setOpen(!open)} aria-expanded={open} title="Coming soon">
        <span className="as-ico"><Ic n="trustiai" /></span><span className="as-label">Coming soon</span><span className="as-chev"><Ic n="chev" s={16} /></span>
      </button>
      {open && <div className="as-group-items">{items.map((i) => <NavLink key={i.href} i={{ ...i, soon: false }} path={path} />)}</div>}
    </div>
  );
}

function Highlight({ me, account, path }: { me: Me; account: Account; path: string }) {
  if (me.cleaning_only) return null;
  if (me.is_owner && me.is_admin) return (
    <Link href="/owner" className="as-hl" aria-current={starts("/owner")(path) ? "page" : undefined} title="Owner Portal">
      <span className="as-ico"><Ic n="owner" /></span><span className="as-label">Owner Portal<small>Revenue, customers and demos</small></span>
    </Link>
  );
  if (!me.is_admin || nativeApp()) return null;
  const days = account.status === "trialing" && account.trialEndsAt ? Math.max(0, Math.ceil((Date.parse(account.trialEndsAt) - Date.now()) / 86400000)) : null;
  return (
    <Link href="/staff/billing" className="as-hl" aria-current={path === "/staff/billing" ? "page" : undefined} title="Plans and billing">
      <span className="as-ico"><Ic n="grow" /></span>
      <span className="as-label">{days !== null ? "Free trial" : "Plans and billing"}<small>{days !== null ? `${days} day${days === 1 ? "" : "s"} left` : account.plan ? `${account.plan[0].toUpperCase()}${account.plan.slice(1)} package` : "Choose a package"}</small></span>
    </Link>
  );
}

function Foot({ me, account, path, mini, onSignOut, alerts }: { me: Me; account: Account; path: string; mini: Mini; onSignOut: () => void; alerts: number }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", down); return () => document.removeEventListener("pointerdown", down);
  }, [open]);
  const initials = (account.name || me.name).split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  const icon = (href: string, n: string, label: string) => <Link href={href} className="as-ibtn" aria-current={starts(href)(path) ? "page" : undefined} title={label} aria-label={label}><Ic n={n} /></Link>;
  return (
    <div className="as-foot" ref={ref}>
      {me.is_admin && !me.cleaning_only ? (
        <Link href="/staff/profile" className="as-me" aria-current={path === "/staff/profile" ? "page" : undefined} title="Your profile: photo, business details, points and reviews">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {mini?.photo ? <img className="as-avatar" src={mini.photo} alt="" /> : <span className="as-avatar">{initials}</span>}
          <span className="as-label"><b>{mini?.name || account.name}</b><small>{mini ? `${mini.level} · ${mini.points} points` : "Set up your profile"}</small></span>
        </Link>
      ) : <button className="as-avatar" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Your account" title={account.name}>{initials}</button>}
      <span className="as-foot-icons">
      {!me.cleaning_only && !me.maintenance_only && <>
        <Link href="/notifications" className="as-ibtn as-bell" aria-current={starts("/notifications")(path) ? "page" : undefined} title="Notifications" aria-label={`Notifications${alerts ? `, ${alerts} new` : ""}`}><Ic n="bell" />{alerts ? <em>{alerts > 99 ? "99+" : alerts}</em> : null}</Link>
        {icon("/staff/team", "team", "Team")}
        {me.is_admin && !me.is_owner && !nativeApp() && icon("/staff/billing", "billing", "Billing")}
        {icon("/staff/settings", "settings", "Settings")}
      </>}
      <button className="as-ibtn" onClick={onSignOut} title="Sign out" aria-label="Sign out"><Ic n="signout" /></button>
      </span>
      {open && (
        <div className="as-menu" role="menu">
          <div className="as-menu-who"><b>{me.name}</b><small>{me.email}</small><small>{account.name}</small></div>
          {me.is_admin && !me.cleaning_only && <Link role="menuitem" href="/staff/profile"><Ic n="user" s={17} />Your profile</Link>}
          {!me.cleaning_only && !me.maintenance_only && <><Link role="menuitem" href="/staff/team"><Ic n="team" s={17} />Team</Link><Link role="menuitem" href="/staff/settings"><Ic n="settings" s={17} />Settings</Link></>}
          {me.cleaning_only && <Link role="menuitem" href="/cleaning/account"><Ic n="user" s={17} />My account</Link>}
          {me.maintenance_only && <Link role="menuitem" href="/staff/account"><Ic n="user" s={17} />My account</Link>}
          {me.is_admin && !me.is_owner && !me.cleaning_only && !nativeApp() && <Link role="menuitem" href="/staff/billing"><Ic n="billing" s={17} />Billing</Link>}
          <button role="menuitem" onClick={onSignOut}><Ic n="signout" s={17} />Sign out</button>
        </div>
      )}
    </div>
  );
}

function SubPanel({ sub, path, counts }: { sub: Sub; path: string; counts: Record<string, number> }) {
  const q = useSearchParams();
  const params = useMemo(() => new URLSearchParams(q?.toString() ?? ""), [q]);
  return (
    <aside className="as-sub" aria-label={sub.title}>
      <div className="as-sub-head"><h2>{sub.title}</h2>{sub.action && <Link href={sub.action.href} className="as-ibtn" title={sub.action.label} aria-label={sub.action.label}><Ic n={sub.action.icon} /></Link>}</div>
      {sub.groups.map((g, i) => (
        <div key={i} className="as-sub-group">
          {g.title && <h3>{g.title}</h3>}
          {g.items.filter((it) => !it.needs || (counts[it.needs] ?? 0) > 0).map((it) => <NavLink key={it.href} i={it.keepType && params.get("type") ? { ...it, href: `${it.href}${it.href.includes("?") ? "&" : "?"}type=${encodeURIComponent(params.get("type")!)}` } : it} path={path} q={params} count={it.badge ? counts[it.badge] : undefined} n={it.n} />)}
        </div>
      ))}
    </aside>
  );
}

function Search({ items, close }: { items: Item[]; close: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState(""), [at, setAt] = useState(0);
  const hits = items.filter((i) => i.label.toLowerCase().includes(q.trim().toLowerCase()));
  useEffect(() => { setAt(0); }, [q]);
  const go = useCallback((i?: Item) => { if (!i) return; close(); router.push(i.href); }, [close, router]);
  return (
    <div className="as-pal-wrap" onClick={close}>
      <div className="as-pal" role="dialog" aria-modal="true" aria-label="Search TrustiHost" onClick={(e) => e.stopPropagation()}>
        <label className="as-pal-in"><Ic n="search" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search TrustiHost: portals, pages and tools"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setAt((a) => Math.min(hits.length - 1, a + 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); }
            else if (e.key === "Enter") go(hits[at]);
            else if (e.key === "Escape") close();
          }} /><kbd>Esc</kbd></label>
        <div className="as-pal-list" role="listbox">
          {hits.length === 0 && <p className="muted small">Nothing matches &quot;{q}&quot;.</p>}
          {hits.map((i, n) => (
            <button key={i.href} role="option" aria-selected={n === at} onMouseEnter={() => setAt(n)} onClick={() => go(i)}>
              <Ic n={i.icon} /><span>{i.label}</span>{i.soon && <em className="as-pill">Soon</em>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
