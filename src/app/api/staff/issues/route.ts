import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { tenantDb } from "@/lib/tenant";
import { techNames } from "@/lib/issues";
import { hostLogins } from "@/lib/crew-hosts";

export const dynamic = "force-dynamic";

type Login = { id: string; account_id: string; own_jobs_only: boolean };
type Stats = { fixed_by_ai: number; fixed: number; avg_rating: number | null };

/** Open jobs, or the latest closed ones, at one host, as seen by one of its team logins. */
async function jobsAt(me: Login, closed: boolean) {
  const s = await db();
  const props = await s<{ id: string; name: string }[]>`select id, name from properties where account_id = ${me.account_id}`;
  const propName = new Map(props.map((p) => [p.id, p.name]));
  const ids = props.map((p) => p.id);
  const t = await tenantDb(me.account_id);
  const only = me.own_jobs_only ? t`i.assigned_tech_id = ${me.id}` : t`true`;
  const rows = ids.length ? await t<{ property_id: string; assigned_tech_id: string | null; status: string; severity: string; created_at: Date; escalated_at: Date | null; closed_at: Date | null; last_role: string | null; last_text: string | null; guest_at: Date | null; staff_at: Date | null }[]>`
    select i.id, i.ref, i.title, i.category, i.severity, i.status, i.guest_name, i.ai_pending, i.created_at, i.updated_at,
      i.escalated_at, i.closed_at, i.assigned_tech_id, i.rating, i.property_id,
      (select count(*)::int from photos ph where ph.issue_id = i.id and ph.kind = 'report') as photo_count,
      i.guest_lang, lm.role as last_role, coalesce(lm.body_en, lm.body) as last_text, lm.created_at as last_at,
      (select max(m.created_at) from messages m where m.issue_id = i.id and m.role = 'guest') as guest_at,
      (select max(m.created_at) from messages m where m.issue_id = i.id and m.role = 'staff') as staff_at
    from issues i
    -- Preview the people in the conversation first; the assistant's messages only when nobody else has written.
    left join lateral (select m.role, m.body, m.body_en, m.created_at from messages m where m.issue_id = i.id and m.role <> 'system' order by (m.role = 'ai'), m.created_at desc limit 1) lm on true
    where i.property_id = any(${ids}) and ${only} and ${closed ? t`i.status in ('fixed', 'resolved')` : t`i.status not in ('fixed', 'resolved')`}
    order by ${closed ? t`i.closed_at desc nulls last` : t`case i.severity when 'emergency' then 0 when 'urgent' then 1 else 2 end, coalesce(i.escalated_at, i.created_at)`}
    limit 200` : [];
  const names = await techNames(rows.map((r) => r.assigned_tech_id));
  const issues = rows.map((r) => ({
    ...r,
    last_text: typeof r.last_text === "string" ? r.last_text.slice(0, 160) : null,
    // A person is handling it and the team hasn't answered the guest's latest message (or hasn't said anything yet).
    needs_reply: ["escalated", "assigned", "on_the_way"].includes(r.status) && (!r.staff_at || (!!r.guest_at && new Date(r.guest_at) > new Date(r.staff_at))),
    guest_at: undefined, staff_at: undefined,
    // The login this job is seen through, so the app can tell "mine" apart and move to the right host when it's opened.
    as: me.id,
    property: propName.get(r.property_id) ?? "", assigned_name: r.assigned_tech_id ? names.get(r.assigned_tech_id) ?? null : null }));
  const [stats] = ids.length ? await t<Stats[]>`
    select count(*) filter (where status = 'resolved')::int as fixed_by_ai,
           count(*) filter (where status = 'fixed')::int as fixed,
           round(avg(rating)::numeric, 1)::float as avg_rating
    from issues i where property_id = any(${ids}) and created_at > now() - interval '30 days' and ${only}` : [{ fixed_by_ai: 0, fixed: 0, avg_rating: null }];
  return { issues, stats };
}

const rank = (sev: string) => (sev === "emergency" ? 0 : sev === "urgent" ? 1 : 2);
const time = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : 0);

/**
 * The queue, from each host's own database. A maintenance company that works for several hosts sees every host's
 * jobs in one list, each marked with the host's name.
 */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff(false, { maintenance: true });
  const closed = new URL(req.url).searchParams.get("view") === "closed";
  if (!me.maintenance_only || !(me.links?.length ?? 0)) return json(await jobsAt(me, closed));

  const hosts = await hostLogins(me);
  const s = await db();
  const logins = await s<Login[]>`select id, account_id, own_jobs_only from technicians where id = any(${hosts.map((h) => h.as)}) and active and maintenance_only`;
  const parts = await Promise.all(logins.map(async (l) => ({ l, r: await jobsAt(l, closed) })));
  const hostName = new Map(hosts.map((h) => [h.as, h.host]));
  const multi = parts.length > 1;
  const issues = parts.flatMap(({ l, r }) => r.issues.map((i) => ({ ...i, host: multi ? hostName.get(l.id) ?? null : null })));
  issues.sort(closed ? (a, b) => time(b.closed_at) - time(a.closed_at) : (a, b) => rank(a.severity) - rank(b.severity) || time(a.escalated_at ?? a.created_at) - time(b.escalated_at ?? b.created_at));
  const rated = parts.filter((p) => p.r.stats.avg_rating !== null);
  const stats: Stats = {
    fixed_by_ai: parts.reduce((n, p) => n + p.r.stats.fixed_by_ai, 0),
    fixed: parts.reduce((n, p) => n + p.r.stats.fixed, 0),
    avg_rating: rated.length ? Math.round((rated.reduce((n, p) => n + p.r.stats.avg_rating!, 0) / rated.length) * 10) / 10 : null,
  };
  return json({ issues: issues.slice(0, 300), stats, hosts: multi ? hosts.map((h) => ({ as: h.as, host: h.host })) : undefined });
});
