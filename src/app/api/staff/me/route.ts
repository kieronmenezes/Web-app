import { db } from "@/lib/db";
import { currentStaff } from "@/lib/auth";
import { waConnected } from "@/lib/whatsapp";
import { handle, json } from "@/lib/http";
import { aiConfigured } from "@/lib/ai";
import { hostawayConfigured, hostawayDiagnosis } from "@/lib/hostaway";
import { videosConfigured } from "@/lib/videos";
import { inboxEnabled } from "@/lib/inbox";
import { accountForRequest, rootDomain, siteOrigin } from "@/lib/domains";
import { activeListings, accountPrice, billingConfigured, getAccount, isUsable, syncAccount } from "@/lib/billing";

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
      listings: await activeListings(a.id), pricePence: accountPrice(a), billingInterval: a.billing_interval === "year" ? "year" : "month", plan: a.is_owner ? null : a.plan_tier ?? "pro", billingReady: billingConfigured(),
      hostawayConnected: hostawayConfigured(a), hostawayAccountId: a.is_owner ? null : a.hostaway_account_id,
      textAlertsOnly: !a.alert_calls,
      address: !a.is_owner && a.subdomain && rootDomain() ? siteOrigin(a.subdomain) : null,
    } : undefined,
    services: me ? {
      ai: aiConfigured(),
      alerts: !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER),
      hostaway: hostawayConfigured(a),
      videos: videosConfigured(),
      inbox: !me.cleaning_only && inboxEnabled(a),
      whatsapp: !me.cleaning_only && !me.maintenance_only && waConnected(a),
    } : undefined,
    wrongAddress: me && raw ? await (async () => { const here = await accountForRequest(req); return here && here.id !== raw.id ? here.name : null; })() : null,
    hostawayCheck: me?.is_admin && a?.is_owner && !hostawayConfigured(a) ? hostawayDiagnosis() : undefined,
  });
});
