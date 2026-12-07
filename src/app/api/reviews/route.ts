import { after } from "next/server";
import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { requireInbox } from "@/lib/inbox";
import { accountProperties } from "@/lib/channels";
import { reviewsDb, syncReviews } from "@/lib/reviews";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Reviews for the Reviews page. `tab=from` (guests' reviews of you; `filter` all | reply | low) or `tab=yours` (guests you can review / have reviewed).
 * Fetches newer reviews in the background when the list is more than a few minutes old.
 */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff();
  await requireInbox(me.account_id);
  const t = await reviewsDb(me.account_id);
  const u = new URL(req.url).searchParams;
  const tab = u.get("tab") === "yours" ? "yours" : "from";
  const filter = u.get("filter") ?? "all";
  const [sync] = await t<{ synced_at: Date | null; error: string | null }[]>`select synced_at, error from reviews_sync where id = 1`;
  const age = sync?.synced_at ? Date.now() - new Date(sync.synced_at).getTime() : Infinity;
  if (!sync?.synced_at) { try { await syncReviews(me.account_id); } catch (e) { console.error("reviews sync failed", e); } }
  else if (age > 5 * 60_000) after(() => syncReviews(me.account_id, 1).catch((e) => console.error("reviews sync failed", e)));

  const where = tab === "yours"
    ? t`role = 'host' and not hidden and (submitted_at is not null or expires_at > now() or expires_at is null)`
    : filter === "reply" ? t`role = 'guest' and not hidden and response is null`
    : filter === "low" ? t`role = 'guest' and not hidden and rating is not null and rating <= 3`
    : t`role = 'guest' and not hidden`;
  const rows = await t<Record<string, unknown>[]>`
    select id, platform, property_id, listing_ref, confirmation_code, guest_name, guest_avatar, rating::float as rating, categories, public_review, private_feedback,
      recommended, response, response_at, replied_by, submitted_at, expires_at, seen_at
    from reviews where ${where}
    order by ${tab === "yours" ? t`(submitted_at is null) desc, expires_at asc nulls last, submitted_at desc nulls last` : t`submitted_at desc nulls last`}
    limit 200`;
  const props = new Map((await accountProperties(me.account_id)).map((p) => [p.id, p.name]));
  for (const r of rows) r.property = r.property_id ? props.get(r.property_id as string) ?? null : null;
  const [stats] = await t<{ avg: number | null; total: number; reply: number; low: number; to_review: number }[]>`
    select round(avg(rating) filter (where role = 'guest' and rating is not null), 2)::float as avg,
      count(*) filter (where role = 'guest' and not hidden)::int as total,
      count(*) filter (where role = 'guest' and not hidden and response is null)::int as reply,
      count(*) filter (where role = 'guest' and not hidden and rating <= 3)::int as low,
      count(*) filter (where role = 'host' and not hidden and submitted_at is null and expires_at > now())::int as to_review
    from reviews`;
  // Looking at guests' reviews counts as having seen them (clears the sidebar number).
  if (tab === "from") await t`update reviews set seen_at = now() where role = 'guest' and seen_at is null`;
  const [after_] = await t<{ synced_at: Date | null; error: string | null }[]>`select synced_at, error from reviews_sync where id = 1`;
  return json({ reviews: rows, stats, sync: after_ ?? null });
});
