import { db } from "./db";
import { HttpError } from "./errors";
import { stripe } from "./billing";
import { DUPLICATE_PENCE, PLANS, roomPence, planByKey, gbp } from "./plans";
import { allReviews, type ReviewRow } from "./listing-review";

/**
 * Back-billing: when listings grouped as one home (or rooms in one building) turn out to be separate homes, the host
 * has been paying the cheaper price since they were grouped. This works out the gap between what they paid and the
 * full price for that time, and TrustiHost can add it to the host's next Stripe bill. The TrustiHost terms the host
 * agrees to when grouping allow this.
 */
const DAY = 86400000, MONTH_DAYS = 30.4375;

/** Whether this home/building is now billed as separate homes. */
const separate = (r: ReviewRow) => r.decision === "rejected" || (r.decision === "auto" && !!r.flag);

/** The full price minus the cheaper price, per month, for this home or building as it is now. */
function monthlyGap(r: ReviewRow) {
  const n = r.listings.length;
  if (n < 2) return 0;
  const yearly = r.billing_interval === "year";
  const plan = planByKey(r.plan_tier) ?? PLANS[1];
  const scale = yearly ? 10 / 12 : 1; // yearly billing is 10 months' price for 12
  const pkg = r.price_pence ? (yearly ? r.price_pence / 12 : r.price_pence) : plan.pence * scale;
  if (r.kind === "home") return Math.max(0, (n - 1) * (pkg - DUPLICATE_PENCE * scale)); // n-1 duplicates were £5 instead of the package price
  return Math.max(0, n * pkg - (pkg + n * roomPence(plan.key) * scale)); // rooms: package once + per room, instead of a package each
}

export type Backbill = { owedPence: number; from: string; to: string; months: number; monthlyPence: number; billable: boolean; why: string | null };

/** What's owed for one home or building: from when the cheaper price started (or the last back-bill) to when it stopped. */
export function backbillFor(r: ReviewRow): Backbill | null {
  if (!separate(r)) return null;
  const start = Math.max(new Date(r.created_at).getTime(), r.backbilled_until ? new Date(r.backbilled_until).getTime() : 0);
  const stoppedAt = r.flagged_at ?? r.decided_at;
  const end = stoppedAt ? new Date(stoppedAt).getTime() : Date.now();
  const months = Math.max(0, (end - start) / DAY / MONTH_DAYS);
  const monthly = monthlyGap(r);
  const owed = Math.round(monthly * months);
  const paying = !!r.stripe_customer_id && !["free"].includes(r.plan_status);
  return {
    owedPence: owed, from: new Date(start).toISOString(), to: new Date(end).toISOString(), months: Math.round(months * 10) / 10, monthlyPence: Math.round(monthly),
    billable: paying && owed >= 100,
    why: !paying ? "This host isn't paying by card, so there's no bill to add it to." : owed < 100 ? "Less than £1 is owed." : null,
  };
}

export async function reviewsWithBackbill() {
  return (await allReviews()).map((r) => ({ ...r, backbill: backbillFor(r) }));
}

/** Adds the back-bill to the host's next Stripe invoice, and records it so the same period is never charged twice. */
export async function chargeBackbill(accountId: string, kind: "home" | "building", key: string, amountPence?: number) {
  const r = (await allReviews()).find((x) => x.account_id === accountId && x.kind === kind && x.key === key);
  if (!r) throw new HttpError(404, "That home wasn't found. Reload the page.");
  const b = backbillFor(r);
  if (!b) throw new HttpError(409, "This home is on the cheaper price, so nothing is owed.");
  if (!b.billable) throw new HttpError(409, b.why ?? "Nothing to charge.");
  const amount = amountPence === undefined ? b.owedPence : Math.round(amountPence);
  if (!Number.isInteger(amount) || amount < 100) throw new HttpError(400, "Enter an amount of at least £1.");
  if (amount > b.owedPence) throw new HttpError(400, `That's more than is owed (${gbp(b.owedPence)}).`);
  const d = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const what = r.kind === "home" ? "duplicate listings" : "rooms";
  await stripe().invoiceItems.create({
    customer: r.stripe_customer_id!, currency: "gbp", amount,
    description: `Back-billing: ${r.name} (${r.listings.length} listings billed as ${what} but found to be separate homes), ${d(b.from)} to ${d(b.to)}`,
    tax_code: process.env.STRIPE_TAX_CODE?.trim() || "txcd_10103001",
    metadata: { account_id: accountId, kind, key },
  });
  const s = await db();
  await s`update listing_reviews set backbilled_until = ${b.to}, backbilled_pence = backbilled_pence + ${amount}, backbilled_at = now()
    where account_id = ${accountId} and kind = ${kind} and key = ${key}`;
  return amount;
}
