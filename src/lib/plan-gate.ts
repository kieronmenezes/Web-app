import type { PortalKey } from "./portals";
import { PLANS, planIncludes } from "./plans";

/**
 * Which package feature a page or API belongs to, so each host only uses what their package includes
 * (Starter, Pro, Complete). Pages and APIs shared by every package (Calendar, Listings, Inbox, Guest CRM,
 * Onboarding, Team, Settings, Billing...) aren't listed and are always open.
 */
const PAGES: [RegExp, PortalKey][] = [
  [/^\/staff(\/guest)?\/?$/, "maintenance"],
  [/^\/cleaning(\/|$)/, "cleaning"],
  [/^\/dynamic-pricing(\/|$)/, "pricing"],
  [/^\/bills(\/|$)/, "bills"],
  [/^\/va(\/|$)/, "va"],
  [/^\/best-bookings(\/|$)/, "best"],
  [/^\/connect(\/|$)/, "connect"],
  [/^\/agent(\/|$)/, "agent"],
  [/^\/finance(\/|$)/, "finance"],
];
const APIS: [RegExp, PortalKey][] = [
  [/^\/api\/staff\/issues(\/|$)/, "maintenance"],
  [/^\/api\/pricing(\/|$)/, "pricing"],
  [/^\/api\/bills(\/|$)/, "bills"],
  [/^\/api\/va(\/|$)/, "va"],
  [/^\/api\/best-bookings(\/|$)/, "best"],
  [/^\/api\/connect(\/|$)/, "connect"],
  [/^\/api\/agent(\/|$)/, "agent"],
  [/^\/api\/finance(\/|$)/, "finance"],
  // AI-written guest replies are part of Complete.
  [/^\/api\/inbox\/[^/]+\/(draft|polish)(\/|$)/, "inbox"],
];

export const pagePortal = (path: string) => PAGES.find(([re]) => re.test(path))?.[1] ?? null;
export const apiPortal = (path: string) => APIS.find(([re]) => re.test(path))?.[1] ?? null;

/** Accounts without a package recorded (older ones) keep Pro, as before. */
export const allowed = (plan: string | null | undefined, k: PortalKey) => planIncludes(plan ?? "pro", k);

/** The cheapest package that includes a feature, e.g. "Pro" or "Complete". */
export const needs = (k: PortalKey) => PLANS.find((p) => p.buyable && p.portals.includes(k))?.name ?? "Complete";
