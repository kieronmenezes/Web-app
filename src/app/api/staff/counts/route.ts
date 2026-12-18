import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { tenantDb } from "@/lib/tenant";
import { requireInbox, inboxDb, siteCounts, NEEDS_REPLY_SQL, SUPPORT_SQL } from "@/lib/inbox";
import { reviewsToDo } from "@/lib/reviews";
import { cdb } from "@/lib/connect";
import { unreadFor } from "@/lib/crew-messages";
import { unreadCount } from "@/lib/notifications";
import { unreadWhatsApp } from "@/lib/whatsapp";
import { unpaidFor } from "@/lib/invoices";
import { overdueCount } from "@/lib/bills";
import { requireVa, vaDb } from "@/lib/va";

export const dynamic = "force-dynamic";

/** Small numbers for the sidebar: unread guest messages, open maintenance jobs and Host Connect offers to review. */
export const GET = handle(async () => {
  const me = await requireStaff(false, { cleaning: true, maintenance: true });
  const out: Record<string, number> = {};
  const safe = async (k: string, f: () => Promise<number>) => { try { const n = await f(); if (n > 0) out[k] = n; } catch { /* not set up for this account */ } };
  await Promise.all([
    safe("crew", async () => (me.maintenance_only ? 0 : unreadFor(me))),
    safe("invoices", async () => (me.maintenance_only ? 0 : unpaidFor(me))),
    safe("whatsapp", async () => (me.cleaning_only || me.maintenance_only ? 0 : unreadWhatsApp(me.account_id))),
    safe("alerts", () => unreadCount(me.links?.length ? me.links : [me.id])),
    safe("maintenance", async () => {
      if (me.cleaning_only) return 0;
      const s = await db();
      // A maintenance company that works for several hosts: count open jobs at every one of them.
      const logins = me.maintenance_only && me.links?.length
        ? await s<{ id: string; account_id: string; own_jobs_only: boolean }[]>`select id, account_id, own_jobs_only from technicians where id = any(${me.links}) and active`
        : [{ id: me.id, account_id: me.account_id, own_jobs_only: me.own_jobs_only }];
      let n = 0;
      for (const l of logins) {
        const props = await s<{ id: string }[]>`select id from properties where account_id = ${l.account_id}`;
        if (!props.length) continue;
        const t = await tenantDb(l.account_id);
        const [r] = await t<{ n: number }[]>`select count(*)::int as n from issues where property_id = any(${props.map((p) => p.id)}) and status not in ('fixed', 'resolved') and ${l.own_jobs_only ? t`assigned_tech_id = ${l.id}` : t`true`}`;
        n += r.n;
      }
      return n;
    }),
    safe("inbox", async () => {
      if (me.cleaning_only || me.maintenance_only) return 0;
      await requireInbox(me.account_id);
      const t = await inboxDb(me.account_id);
      const [r] = await t<{ n: number }[]>`select count(*)::int as n from inbox_threads where not archived and not ${t.unsafe(SUPPORT_SQL)} and ${t.unsafe(NEEDS_REPLY_SQL)}`;
      // Unread per booking site for the menu, and whether any conversations come from other sites (Expedia, Google...).
      const sites = await siteCounts(me.account_id);
      for (const [k, v] of Object.entries(sites)) if (v.unread) out[`inbox_${k}`] = v.unread;
      if (sites.other.total) out.inbox_has_other = sites.other.total;
      return r.n;
    }),
    // VA Desk: open tickets that are mine or nobody's.
    safe("va", async () => {
      if (me.cleaning_only || me.maintenance_only) return 0;
      await requireVa(me.account_id);
      const t = await vaDb(me.account_id);
      const [r] = await t<{ n: number }[]>`select count(*)::int as n from va_tickets where account_id = ${me.account_id} and status <> 'done' and (assignee is null or assignee = ${me.id})`;
      return r.n;
    }),
    safe("bills", async () => (me.is_admin && !me.cleaning_only && !me.maintenance_only ? overdueCount(me.account_id) : 0)),
    safe("reviews", async () => {
      if (me.cleaning_only || me.maintenance_only) return 0;
      await requireInbox(me.account_id);
      return reviewsToDo(me.account_id);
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
