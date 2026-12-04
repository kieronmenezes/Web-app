import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { tenantDb } from "@/lib/tenant";
import { requireInbox, inboxDb } from "@/lib/inbox";
import { cdb } from "@/lib/connect";
import { unreadFor } from "@/lib/crew-messages";
import { unreadCount } from "@/lib/notifications";
import { unpaidFor } from "@/lib/invoices";

export const dynamic = "force-dynamic";

/** Small numbers for the sidebar: unread guest messages, open maintenance jobs and Host Connect offers to review. */
export const GET = handle(async () => {
  const me = await requireStaff(false, { cleaning: true, maintenance: true });
  const out: Record<string, number> = {};
  const safe = async (k: string, f: () => Promise<number>) => { try { const n = await f(); if (n > 0) out[k] = n; } catch { /* not set up for this account */ } };
  await Promise.all([
    safe("crew", async () => (me.maintenance_only ? 0 : unreadFor(me))),
    safe("invoices", async () => (me.maintenance_only ? 0 : unpaidFor(me))),
    safe("alerts", () => unreadCount(me.links?.length ? me.links : [me.id])),
    safe("maintenance", async () => {
      if (me.cleaning_only) return 0;
      const s = await db();
      const props = await s<{ id: string }[]>`select id from properties where account_id = ${me.account_id}`;
      if (!props.length) return 0;
      const t = await tenantDb(me.account_id);
      const [r] = await t<{ n: number }[]>`select count(*)::int as n from issues where property_id = any(${props.map((p) => p.id)}) and status not in ('fixed', 'resolved') and ${me.own_jobs_only ? t`assigned_tech_id = ${me.id}` : t`true`}`;
      return r.n;
    }),
    safe("inbox", async () => {
      if (me.cleaning_only || me.maintenance_only) return 0;
      await requireInbox(me.account_id);
      const t = await inboxDb(me.account_id);
      const [r] = await t<{ n: number }[]>`select count(*)::int as n from inbox_threads where not archived and last_incoming and (seen_at is null or seen_at < last_message_at)`;
      return r.n;
    }),
    safe("connect", async () => {
      if (!me.is_admin || me.cleaning_only) return 0;
      const s = await cdb();
      const [r] = await s<{ n: number }[]>`select count(*)::int as n from connect_offers o join connect_listings l on l.id = o.listing_id
        where l.account_id = ${me.account_id} and l.status = 'open' and o.status = 'pending'`;
      return r.n;
    }),
  ]);
  return json(out);
});
