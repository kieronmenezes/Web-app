import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";

export const dynamic = "force-dynamic";

/** The queue: open jobs, or the latest closed ones. */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff();
  const closed = new URL(req.url).searchParams.get("view") === "closed";
  const s = await db();
  const rows = await s`
    select i.id, i.ref, i.title, i.category, i.severity, i.status, i.guest_name, i.ai_pending, i.created_at, i.updated_at,
      i.escalated_at, i.closed_at, i.assigned_tech_id, i.rating, p.name as property, t.name as assigned_name,
      (select count(*)::int from photos ph where ph.issue_id = i.id and ph.kind = 'report') as photo_count
    from issues i join properties p on p.id = i.property_id left join technicians t on t.id = i.assigned_tech_id
    where p.account_id = ${me.account_id} and ${closed ? s`i.status in ('fixed', 'resolved')` : s`i.status not in ('fixed', 'resolved')`}
    order by ${closed ? s`i.closed_at desc nulls last` : s`case i.severity when 'emergency' then 0 when 'urgent' then 1 else 2 end, coalesce(i.escalated_at, i.created_at)`}
    limit 200`;
  const [stats] = await s<{ fixed_by_ai: number; fixed: number; avg_rating: number | null }[]>`
    select count(*) filter (where i.status = 'resolved')::int as fixed_by_ai,
           count(*) filter (where i.status = 'fixed')::int as fixed,
           round(avg(i.rating)::numeric, 1)::float as avg_rating
    from issues i join properties p on p.id = i.property_id where p.account_id = ${me.account_id} and i.created_at > now() - interval '30 days'`;
  return json({ issues: rows, stats });
});
