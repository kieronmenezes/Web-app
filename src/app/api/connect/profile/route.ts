import { randomBytes } from "node:crypto";
import { requireStaff } from "@/lib/auth";
import { handle, json, str, bad } from "@/lib/http";
import { cdb, myProfile, publicProfiles, stripProfile, reviewsAbout, settleStars, publicProfiles as pp } from "@/lib/connect";
import { redact, HOST_TYPES, POINTS, levelFor, type PointReason } from "@/lib/connect-shared";

export const dynamic = "force-dynamic";

/** Your Host Connect profile, points and reviews. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  const s = await cdb();
  await settleStars(s).catch(() => {});
  const p = await myProfile(me.account_id);
  const pub = p ? stripProfile((await publicProfiles(s, [me.account_id])).get(me.account_id)) : null;
  const [{ hosts }] = await s<{ hosts: number }[]>`select count(*)::int as hosts from connect_profiles where not suspended and agreed_at is not null`;
  const [{ open }] = await s<{ open: number }[]>`select count(*)::int as open from connect_listings where status = 'open' and check_in >= current_date`;
  if (!p) return json({ profile: null, joined: false, public: null, network: { hosts, open }, suggested: me.account_name });

  const history = await s<{ points: number; reason: PointReason; created_at: Date; ref: string }[]>`select points, reason, created_at, ref from connect_points where account_id = ${me.account_id} order by created_at desc, id desc limit 40`;
  // Transfers where the guest has confirmed and the review is still to do (or waiting on the other host).
  const pending = await s<{ offer_id: string; ref: string; city: string; check_in: string; check_out: string; other: string; mine: boolean; theirs: boolean; as_lister: boolean }[]>`
    select o.id as offer_id, l.ref, l.city, to_char(l.check_in, 'YYYY-MM-DD') as check_in, to_char(l.check_out, 'YYYY-MM-DD') as check_out,
      case when l.account_id = ${me.account_id} then o.account_id else l.account_id end as other,
      exists (select 1 from connect_reviews r where r.offer_id = o.id and r.from_account = ${me.account_id}) as mine,
      exists (select 1 from connect_reviews r where r.offer_id = o.id and r.from_account <> ${me.account_id}) as theirs,
      l.account_id = ${me.account_id} as as_lister
    from connect_offers o join connect_listings l on l.id = o.listing_id
    where o.status in ('confirmed','completed') and (o.account_id = ${me.account_id} or l.account_id = ${me.account_id})
    order by l.check_in desc limit 40`;
  const others = await pp(s, [...new Set(pending.map((x) => x.other))]);
  const level = levelFor(pub?.points ?? 0);
  // This year's money from Host Connect: referral fees paid to you, and stays you took from other hosts.
  const [earn] = await s<{ fees: number; stays: number; swaps: number }[]>`
    select coalesce(sum(o.fee_pence) filter (where l.account_id = ${me.account_id} and o.fee_paid_at is not null), 0)::int as fees,
      coalesce(sum(o.price_pence) filter (where o.account_id = ${me.account_id}), 0)::int as stays,
      count(*)::int as swaps
    from connect_offers o join connect_listings l on l.id = o.listing_id
    where o.status in ('confirmed','completed') and (o.account_id = ${me.account_id} or l.account_id = ${me.account_id})
      and l.check_in >= date_trunc('year', current_date)`;
  // Swaps that just paid out (last 14 days): both hosts get confetti once.
  const celebrate = await s<{ id: string; ref: string; fee: number; mine: boolean }[]>`
    select o.id::text, l.ref, coalesce(o.fee_pence, 0)::int as fee, l.account_id = ${me.account_id} as mine
    from connect_offers o join connect_listings l on l.id = o.listing_id
    where o.status in ('confirmed','completed') and (o.account_id = ${me.account_id} or l.account_id = ${me.account_id})
      and coalesce(o.fee_paid_at, o.updated_at) > now() - interval '14 days' and (o.fee_paid_at is not null or coalesce(o.fee_pence, 0) = 0)`;
  return json({
    profile: p, joined: !!p.agreed_at, public: pub, network: { hosts, open }, celebrate, earnings: earn ?? { fees: 0, stays: 0, swaps: 0 }, suggested: me.account_name, level,
    history: history.map((h) => ({ points: h.points, label: POINTS[h.reason]?.label ?? h.reason, date: h.created_at })),
    reviews: await reviewsAbout(s, me.account_id),
    toReview: pending.filter((x) => !x.mine).map((x) => ({ offerId: x.offer_id, ref: x.ref, city: x.city, check_in: x.check_in, check_out: x.check_out, theirs: x.theirs, asLister: x.as_lister, host: stripProfile(others.get(x.other)) })),
    waiting: pending.filter((x) => x.mine && !x.theirs).length,
  });
});

/** Save your profile. Joining Host Connect also needs you to agree to the rules (once). */
export const PUT = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  const name = str(b.displayName, 60, "Trading name");
  if (redact(name).hidden) bad("Your trading name can't include contact details or links.");
  const tagline = str(b.tagline, 90, "Tagline", false);
  if (redact(tagline).hidden) bad("Your tagline can't include contact details or links.");
  const bio = redact(str(b.bio, 1200, "About your business", false)).text;
  const hostType = (HOST_TYPES as readonly string[]).includes(b.hostType) ? b.hostType : "";
  const cities = (Array.isArray(b.cities) ? b.cities : String(b.cities ?? "").split(","))
    .map((c: unknown) => String(c).trim()).filter(Boolean).slice(0, 12).map((c: string) => c.slice(0, 40));
  const existing = await myProfile(me.account_id);
  const joining = !existing?.agreed_at && b.agree === true;
  if (joining && !cities.length) bad("Add at least one town or city you host in.");
  if (existing?.agreed_at && !cities.length) bad("Add at least one town or city you host in.");
  const s = await cdb();
  await s`insert into connect_profiles (account_id, handle, display_name, tagline, host_type, bio, cities, agreed_at)
    values (${me.account_id}, ${randomBytes(6).toString("hex")}, ${name}, ${tagline}, ${hostType}, ${bio}, ${cities}, ${joining ? new Date() : null})
    on conflict (account_id) do update set display_name = excluded.display_name, tagline = excluded.tagline, host_type = excluded.host_type, bio = excluded.bio,
      cities = excluded.cities, agreed_at = coalesce(connect_profiles.agreed_at, excluded.agreed_at)`;
  return json({ ok: true });
});
