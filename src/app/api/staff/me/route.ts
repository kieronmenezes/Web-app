import { roomPenceFor } from "@/lib/plans";
import { db } from "@/lib/db";
import { currentStaff } from "@/lib/auth";
import { waConnected } from "@/lib/whatsapp";
import { handle, json } from "@/lib/http";
import { aiConfigured } from "@/lib/ai";
import { repullConfigured } from "@/lib/repull";
import { videosConfigured } from "@/lib/videos";
import { inboxEnabled } from "@/lib/inbox";
import { accountForRequest, rootDomain, siteOrigin } from "@/lib/domains";
import { accountPrice, billingConfigured, getAccount, isUsable, listingCounts, syncAccount } from "@/lib/billing";

export const dynamic = "force-dynamic";

/** Who is signed in, their host account and plan, and whether first-run setup is still needed. */
export const GET = handle(async (req: Request) => {
  const s = await db();
  const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from technicians`;
  const me = await currentStaff();
  const raw = me ? await getAccount(me.account_id) : null;
  const a = raw ? await syncAccount(raw) : null;
  return json({
    me,
    needsSetup: n === 0,
    setupNeedsCode: !!process.env.SETUP_CODE,
    account: a ? {
      id: a.id, name: a.name, isOwner: a.is_owner, status: a.plan_status, usable: isUsable(a),
      trialEndsAt: a.trial_ends_at, periodEndsAt: a.period_ends_at, cancelAt: a.cancel_at, hasSubscription: !!a.stripe_subscription_id,
      ...(await listingCounts(a.id).then((c) => ({ listings: c.total, homes: c.homes, extras: c.extras, dups: c.dups, rooms: c.rooms }))), paidHomes: a.paid_homes ?? 0, paidRooms: a.paid_rooms ?? 0, paidDups: a.paid_dups ?? 0, pricePence: accountPrice(a), roomPence: roomPenceFor(a), billingInterval: a.billing_interval === "year" ? "year" : "month", plan: a.is_owner ? null : a.plan_tier ?? "pro", billingReady: billingConfigured(),
      textAlertsOnly: !a.alert_calls,
      address: !a.is_owner && a.subdomain && rootDomain() ? siteOrigin(a.subdomain) : null,
    } : undefined,
    services: me ? {
      ai: aiConfigured(),
      alerts: !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER),
      repull: repullConfigured(a),
      videos: videosConfigured(),
      inbox: !me.cleaning_only && inboxEnabled(a),
      whatsapp: !me.cleaning_only && !me.maintenance_only && waConnected(a),
    } : undefined,
    wrongAddress: me && raw ? await (async () => { const here = await accountForRequest(req); return here && here.id !== raw.id ? here.name : null; })() : null,
  });
});
