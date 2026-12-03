import { requireStaff } from "@/lib/auth";
import { handle, json, str, bad } from "@/lib/http";
import { cdb, requireProfile, clean } from "@/lib/connect";

export const dynamic = "force-dynamic";

/** After check-out, each host rates the other. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  await requireProfile(me.account_id);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Not found.", 404);
  const s = await cdb();
  const [o] = await s<{ account_id: string; lister: string; status: string; check_out: string }[]>`
    select o.account_id, l.account_id as lister, o.status, to_char(l.check_out, 'YYYY-MM-DD') as check_out from connect_offers o join connect_listings l on l.id = o.listing_id where o.id = ${id}`;
  if (!o || (o.account_id !== me.account_id && o.lister !== me.account_id)) bad("Not found.", 404);
  if (!["confirmed", "completed"].includes(o.status) || o.check_out > new Date().toISOString().slice(0, 10)) bad("You can leave a review after check-out.");
  const b = await req.json().catch(() => ({}));
  const stars = Number(b.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) bad("Choose 1 to 5 stars.");
  const to = o.account_id === me.account_id ? o.lister : o.account_id;
  await s`insert into connect_reviews (offer_id, from_account, to_account, stars, comment) values (${id}, ${me.account_id}, ${to}, ${stars}, ${clean(str(b.comment, 600, "Comment", false))})
    on conflict (offer_id, from_account) do update set stars = excluded.stars, comment = excluded.comment`;
  return json({ ok: true });
});
