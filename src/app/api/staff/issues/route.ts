import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { tenantDb } from "@/lib/tenant";
import { techNames } from "@/lib/issues";

export const dynamic = "force-dynamic";

/** The queue: open jobs, or the latest closed ones, from the host's own database. */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff();
  const closed = new URL(req.url).searchParams.get("view") === "closed";
  const s = await db();
  const props = await s<{ id: string; name: string }[]>`select id, name from properties where account_id = ${me.account_id}`;
  const propName = new Map(props.map((p) => [p.id, p.name]));
  const ids = props.map((p) => p.id);
  const t = await tenantDb(me.account_id);
  const rows = ids.length ? await t<{ property_id: string; assigned_tech_id: string | null }[]>`
    select i.id, i.ref, i.title, i.category, i.severity, i.status, i.guest_name, i.ai_pending, i.created_at, i.updated_at,
      i.escalated_at, i.closed_at, i.assigned_tech_id, i.rating, i.property_id,
      (select count(*)::int from photos ph where ph.issue_id = i.id and ph.kind = 'report') as photo_count
    from issues i
    where i.property_id = any(${ids}) and ${closed ? t`i.status in ('fixed', 'resolved')` : t`i.status not in ('fixed', 'resolved')`}
    order by ${closed ? t`i.closed_at desc nulls last` : t`case i.severity when 'emergency' then 0 when 'urgent' then 1 else 2 end, coalesce(i.escalated_at, i.created_at)`}
    limit 200` : [];
  const names = await techNames(rows.map((r) => r.assigned_tech_id));
  const issues = rows.map((r) => ({ ...r, property: propName.get(r.property_id) ?? "", assigned_name: r.assigned_tech_id ? names.get(r.assigned_tech_id) ?? null : null }));
  const [stats] = ids.length ? await t<{ fixed_by_ai: number; fixed: number; avg_rating: number | null }[]>`
    select count(*) filter (where status = 'resolved')::int as fixed_by_ai,
           count(*) filter (where status = 'fixed')::int as fixed,
           round(avg(rating)::numeric, 1)::float as avg_rating
    from issues where property_id = any(${ids}) and created_at > now() - interval '30 days'` : [{ fixed_by_ai: 0, fixed: 0, avg_rating: null }];
  return json({ issues, stats });
});
