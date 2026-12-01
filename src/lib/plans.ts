/**
 * TrustiHost packages. Change prices or contents here; everything else (website, sign-up, billing, owner dashboard) follows.
 * Prices are per listing shown to guests, per month, in pence.
 */
import type { PortalKey } from "./portals";

export type PlanKey = "starter" | "pro" | "complete";

export const PLANS: { key: PlanKey; name: string; pence: number; tagline: string; portals: PortalKey[]; extras: string[]; buyable: boolean }[] = [
  {
    key: "starter", name: "Starter", pence: 250, tagline: "Keep every calendar in sync.",
    portals: ["channels"], extras: ["Unlimited team members", "Email support"], buyable: false, // waitlist until Channel Manager is built
  },
  {
    key: "pro", name: "Pro", pence: 500, tagline: "Run your turnovers and maintenance in one place.",
    portals: ["channels", "maintenance", "cleaning"], extras: ["AI troubleshooting in 27 languages", "Text alerts to your team", "Hostaway sync", "Unlimited team members"], buyable: true,
  },
  {
    key: "complete", name: "Complete", pence: 900, tagline: "Everything, including guest messaging.",
    portals: ["channels", "maintenance", "cleaning", "connect"], extras: ["AI troubleshooting in 27 languages", "Text alerts to your team", "Hostaway sync", "AI-drafted guest replies", "Priority support"], buyable: true,
  },
];

export const TRIAL_DAYS = 30;
export const planByKey = (k: string | null | undefined) => PLANS.find((p) => p.key === k) ?? null;
export const buyablePlan = (k: unknown) => PLANS.find((p) => p.key === k && p.buyable) ?? null;
export const gbp = (pence: number) => `£${(pence / 100).toFixed(2)}`;
export const planIncludes = (k: string | null | undefined, portal: PortalKey) => !!planByKey(k)?.portals.includes(portal);
