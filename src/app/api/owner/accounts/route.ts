import { db } from "@/lib/db";
import { requireOwner } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { PRICE_PENCE } from "@/lib/billing";

export const dynamic = "force-dynamic";

/** For TrustiHost only: every host account with its plan, listings and activity. */
export const GET = handle(async () => {
  await requireOwner();
  const s = await db();
  const accounts = await s`
    select a.id, a.name, a.is_owner, a.plan_status, a.trial_ends_at, a.period_ends_at, a.cancel_at, a.created_at, a.billed_quantity,
      a.stripe_customer_id,
      (select count(*)::int from properties p where p.account_id = a.id and p.active) as listings,
      (select count(*)::int from properties p where p.account_id = a.id) as all_properties,
      (select count(*)::int from technicians t where t.account_id = a.id and t.active) as team,
      (select count(*)::int from issues i join properties p on p.id = i.property_id where p.account_id = a.id and i.created_at > now() - interval '30 days') as reports_30d,
      (select t.email from technicians t where t.account_id = a.id and t.is_admin order by t.created_at limit 1) as admin_email,
      (select t.name from technicians t where t.account_id = a.id and t.is_admin order by t.created_at limit 1) as admin_name
    from accounts a order by a.is_owner desc, a.created_at desc`;
  return json({ accounts, pricePence: PRICE_PENCE });
});
