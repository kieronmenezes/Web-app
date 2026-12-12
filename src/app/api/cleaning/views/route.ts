import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { cleaningDb, requireCleaningPlan } from "@/lib/cleaning";

export const dynamic = "force-dynamic";

/** What a saved view remembers: which cleaners and which listing to show. */
type Filters = { cleaners: string[]; propertyId: string };

function filtersOf(v: unknown): Filters {
  const f = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const cleaners = Array.isArray(f.cleaners) ? f.cleaners.filter((x): x is string => typeof x === "string" && (x === "none" || /^[0-9a-f-]{36}$/i.test(x))).slice(0, 100) : [];
  const propertyId = typeof f.propertyId === "string" && /^[0-9a-f-]{36}$/i.test(f.propertyId) ? f.propertyId : "";
  return { cleaners, propertyId };
}

const idOf = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : bad("View not found.", 404));

/** The signed-in host's saved Cleaning Portal views. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  await requireCleaningPlan(me.account_id);
  const t = await cleaningDb(me.account_id);
  const views = await t<{ id: string; name: string; filters: Filters; pinned: boolean }[]>`
    select id, name, filters, pinned from clean_views where staff_id = ${me.id} order by pinned desc, created_at`;
  return json({ views });
});

/** Save the current filters as a named view (optionally pinned as the default). */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  await requireCleaningPlan(me.account_id);
  const body = await req.json().catch(() => ({}));
  const name = str(body.name, 60, "View name");
  const pinned = body.pinned === true;
  const t = await cleaningDb(me.account_id);
  const [{ n }] = await t<{ n: number }[]>`select count(*)::int as n from clean_views where staff_id = ${me.id}`;
  if (n >= 30) bad("You can save up to 30 views. Delete one first.");
  if (pinned) await t`update clean_views set pinned = false where staff_id = ${me.id}`;
  const [v] = await t<{ id: string }[]>`insert into clean_views (staff_id, name, filters, pinned)
    values (${me.id}, ${name}, ${t.json(filtersOf(body.filters) as never)}, ${pinned}) returning id`;
  return json({ id: v.id }, 201);
});

/** Pin (make default) or unpin a view. Only one view is pinned at a time. */
export const PATCH = handle(async (req: Request) => {
  const me = await requireStaff(true);
  await requireCleaningPlan(me.account_id);
  const body = await req.json().catch(() => ({}));
  const id = idOf(body.id);
  const t = await cleaningDb(me.account_id);
  if (body.pinned === true) await t`update clean_views set pinned = (id = ${id}) where staff_id = ${me.id}`;
  else await t`update clean_views set pinned = false where id = ${id} and staff_id = ${me.id}`;
  return json({ ok: true });
});

export const DELETE = handle(async (req: Request) => {
  const me = await requireStaff(true);
  await requireCleaningPlan(me.account_id);
  const id = idOf(new URL(req.url).searchParams.get("id"));
  const t = await cleaningDb(me.account_id);
  await t`delete from clean_views where id = ${id} and staff_id = ${me.id}`;
  return json({ ok: true });
});
