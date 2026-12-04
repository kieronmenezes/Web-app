import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { tenantDb } from "@/lib/tenant";
import { techNames } from "@/lib/issues";

export const dynamic = "force-dynamic";

/** The queue: open jobs, or the latest closed ones, from the host's own database. */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff(false, { maintenance: true });
  const closed = new URL(req.url).searchParams.get("view") === "closed";
  const s = await db();
  const props = await s<{ id: string; name: string }[]>`select id, name from properties where account_id = ${me.account_id}`;
  const propName = new Map(props.map((p) => [p.id, p.name]));
  const ids = props.map((p) => p.id);
  const t = await tenantDb(me.account_id);
  const rows = ids.length ? await t<{ property_id: string; assigned_tech_id: string | null; status: string; last_role: string | null; last_text: string | null; guest_at: Date | null; staff_at: Date | null }[]>`
    select i.id, i.ref, i.title, i.category, i.severity, i.status, i.guest_name, i.ai_pending, i.created_at, i.updated_at,
      i.escalated_at, i.closed_at, i.assigned_tech_id, i.rating, i.property_id,
      (select count(*)::int from photos ph where ph.issue_id = i.id and ph.kind = 'report') as photo_count,
      i.guest_lang, lm.role as last_role, coalesce(lm.body_en, lm.body) as last_text, lm.created_at as last_at,
      (select max(m.created_at) from messages m where m.issue_id = i.id and m.role = 'guest') as guest_at,
      (select max(m.created_at) from messages m where m.issue_id = i.id and m.role = 'staff') as staff_at
    from issues i
    -- Preview the people in the conversation first; the assistant's messages only when nobody else has written.
    left join lateral (select m.role, m.body, m.body_en, m.created_at from messages m where m.issue_id = i.id and m.role <> 'system' order by (m.role = 'ai'), m.created_at desc limit 1) lm on true
    where i.property_id = any(${ids}) and ${me.own_jobs_only ? t`i.assigned_tech_id = ${me.id}` : t`true`} and ${closed ? t`i.status in ('fixed', 'resolved')` : t`i.status not in ('fixed', 'resolved')`}
    order by ${closed ? t`i.closed_at desc nulls last` : t`case i.severity when 'emergency' then 0 when 'urgent' then 1 else 2 end, coalesce(i.escalated_at, i.created_at)`}
    limit 200` : [];
  const names = await techNames(rows.map((r) => r.assigned_tech_id));
  const issues = rows.map((r) => ({
    ...r,
    last_text: typeof r.last_text === "string" ? r.last_text.slice(0, 160) : null,
    // The guest wrote last and a person (not the assistant) is handling it: someone owes them a reply.
    // A person is handling it and the team hasn't answered the guest's latest message (or hasn't said anything yet).
    needs_reply: ["escalated", "assigned", "on_the_way"].includes(r.status) && (!r.staff_at || (!!r.guest_at && new Date(r.guest_at) > new Date(r.staff_at))),
    guest_at: undefined, staff_at: undefined,
    property: propName.get(r.property_id) ?? "", assigned_name: r.assigned_tech_id ? names.get(r.assigned_tech_id) ?? null : null }));
  const [stats] = ids.length ? await t<{ fixed_by_ai: number; fixed: number; avg_rating: number | null }[]>`
    select count(*) filter (where status = 'resolved')::int as fixed_by_ai,
           count(*) filter (where status = 'fixed')::int as fixed,
           round(avg(rating)::numeric, 1)::float as avg_rating
    from issues where property_id = any(${ids}) and created_at > now() - interval '30 days' and ${me.own_jobs_only ? t`assigned_tech_id = ${me.id}` : t`true`}` : [{ fixed_by_ai: 0, fixed: 0, avg_rating: null }];
  return json({ issues, stats });
});
