import { db } from "@/lib/db";
import { requireOwner } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { monthlyEquivalent } from "@/lib/billing";
import { tenantDb } from "@/lib/tenant";

export const dynamic = "force-dynamic";

/** For TrustiHost only: every host account with its plan, listings and activity. */
export const GET = handle(async () => {
  await requireOwner();
  const s = await db();
  const accounts = await s`
    select a.id, a.name, a.is_owner, a.db_name, a.subdomain, a.plan_tier, a.price_pence, a.billing_interval, a.plan_status, a.trial_ends_at, a.period_ends_at, a.cancel_at, a.created_at, a.billed_quantity,
      a.stripe_customer_id,
      (select count(*)::int from properties p where p.account_id = a.id and p.active) as listings,
      (select count(*)::int from properties p where p.account_id = a.id) as all_properties,
      (select count(*)::int from technicians t where t.account_id = a.id and t.active) as team,
      (select t.email from technicians t where t.account_id = a.id and t.is_admin order by t.created_at limit 1) as admin_email,
      (select t.name from technicians t where t.account_id = a.id and t.is_admin order by t.created_at limit 1) as admin_name,
      (select coalesce(array_agg(pi.portal order by pi.portal), '{}') from portal_interest pi where pi.account_id = a.id) as interest
    from accounts a order by a.is_owner desc, a.created_at desc`;
  // Reports live in each host's own database, so count them there.
  const withReports = await Promise.all(accounts.map(async (a) => {
    let reports = 0;
    try {
      const props = await s<{ id: string }[]>`select id from properties where account_id = ${a.id}`;
      if (props.length) {
        const t = await tenantDb(a.id as string);
        [{ n: reports }] = await t<{ n: number }[]>`select count(*)::int as n from issues where property_id = any(${props.map((p) => p.id)}) and created_at > now() - interval '30 days'`;
      }
    } catch (e) { console.error("couldn't count reports for", a.id, e); }
    return { ...a, reports_30d: reports, own_database: !!a.db_name, price: monthlyEquivalent({ price_pence: a.price_pence as number | null, plan_tier: a.plan_tier as string | null, billing_interval: a.billing_interval as string }) };
  }));
  const waitlist = await s`select plan, name, email, company, listings, created_at from waitlist order by created_at desc limit 500`;
  const demos = await s`select id, name, email, phone, company, listings, best_time, message, created_at from demo_requests order by created_at desc limit 500`;
  return json({ accounts: withReports, waitlist, demos });
});
