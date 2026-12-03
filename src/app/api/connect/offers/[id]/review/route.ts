import { requireStaff } from "@/lib/auth";
import { handle, json, str, bad } from "@/lib/http";
import { award, cdb, requireProfile, clean, settleStars, textHost } from "@/lib/connect";
import { ASPECTS, REVIEW_BLIND_DAYS } from "@/lib/connect-shared";

export const dynamic = "force-dynamic";

/**
 * Once the guest has confirmed (so their details have been handed over), each host reviews the other, like guests and
 * hosts do on booking sites. Reviews stay hidden until both have reviewed, or REVIEW_BLIND_DAYS pass, and can't be changed.
 */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const p = await requireProfile(me.account_id);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Not found.", 404);
  const s = await cdb();
  const [o] = await s<{ account_id: string; lister: string; status: string; ref: string }[]>`
    select o.account_id, l.account_id as lister, o.status, l.ref from connect_offers o join connect_listings l on l.id = o.listing_id where o.id = ${id}`;
  if (!o || (o.account_id !== me.account_id && o.lister !== me.account_id)) bad("Not found.", 404);
  if (!["confirmed", "completed"].includes(o.status)) bad("You can review once the guest has confirmed the transfer.");
  const b = await req.json().catch(() => ({}));
  const rate = (v: unknown, label: string, required: boolean) => {
    if (v == null || v === "" || v === 0) { if (required) bad(`Rate ${label.toLowerCase()} from 1 to 5 stars.`); return null; }
    const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 5) bad(`Rate ${label.toLowerCase()} from 1 to 5 stars.`); return n;
  };
  const stars = rate(b.stars, "Overall", true)!;
  const aspects = Object.fromEntries(ASPECTS.map((a) => [a.key, rate(b[a.key], a.label, false)]));
  const again = typeof b.again === "boolean" ? b.again : null;
  const to = o.account_id === me.account_id ? o.lister : o.account_id;
  const done = await s`insert into connect_reviews (offer_id, from_account, to_account, stars, communication, accuracy, reliability, again, comment)
    values (${id}, ${me.account_id}, ${to}, ${stars}, ${aspects.communication}, ${aspects.accuracy}, ${aspects.reliability}, ${again}, ${clean(str(b.comment, 800, "Review", false))})
    on conflict (offer_id, from_account) do nothing returning offer_id`;
  if (!done.length) bad("You've already reviewed this transfer. Reviews can't be changed.");
  await award(s, me.account_id, "reviewed", id);
  const both = (await s`select 1 from connect_reviews where offer_id = ${id}`).length === 2;
  if (both) { await settleStars(s); await textHost(to, `${p.display_name} reviewed you for ${o.ref}. Both reviews are now on your Host Connect profiles.`); }
  else await textHost(to, `${p.display_name} reviewed you for ${o.ref}. Leave your review of them to see it: reviews appear when you've both reviewed, or after ${REVIEW_BLIND_DAYS} days.`);
  return json({ ok: true, published: both });
});
