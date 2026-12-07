import { HttpError } from "./errors";
import { randomUUID } from "node:crypto";
import { accountProperties } from "./channels";
import { inboxDb, requireInbox } from "./inbox";
import { repull, repullCred, type Cred } from "./repull";
import { hostsOf, send } from "./notifications";

/**
 * Reviews from the booking sites (Airbnb, Booking.com, Vrbo, Expedia), kept in the host's own database:
 * - role "guest": a guest's review of the stay, which the host can reply to (once, publicly);
 * - role "host": the host's review of a guest, written from TrustiHost while the site's window is open.
 */
type Sql = Awaited<ReturnType<typeof inboxDb>>;

const SCHEMA = `
create table if not exists reviews (
  id uuid primary key default gen_random_uuid(),
  external_id text not null unique,     -- the booking connection's review id
  role text not null,                   -- guest (about you) | host (yours, about a guest)
  platform text,                        -- airbnb | booking | vrbo | expedia
  listing_ref text,
  property_id uuid,
  reservation_ref text,
  confirmation_code text,
  guest_name text,
  guest_avatar text,
  rating numeric,
  categories jsonb not null default '[]',
  public_review text,
  private_feedback text,
  recommended boolean,
  response text,
  response_at timestamptz,
  replied_by text,
  submitted_at timestamptz,
  expires_at timestamptz,
  hidden boolean not null default false,
  seen_at timestamptz,
  synced_at timestamptz not null default now()
);
create index if not exists reviews_role_idx on reviews(role, submitted_at desc nulls last);
create table if not exists reviews_sync (id int primary key default 1, synced_at timestamptz, error text);
`;
const ready = new WeakMap<object, Promise<void>>();
export async function reviewsDb(accountId: string): Promise<Sql> {
  const t = await inboxDb(accountId);
  if (!ready.has(t)) ready.set(t, t.unsafe(SCHEMA).then(() => undefined).catch((e) => { ready.delete(t); throw e; }));
  await ready.get(t);
  return t;
}

type Raw = {
  id?: string | number; externalId?: string; platform?: string | null; listingId?: string | number | null; reservationId?: string | null; reservationConfirmationCode?: string | null;
  guestName?: string | null; guestAvatar?: string | null; reviewerRole?: string; rating?: number | null; categories?: { category?: string; rating?: number | null; comment?: string | null }[];
  publicReview?: string | null; privateFeedback?: string | null; isRevieweeRecommended?: boolean | null; response?: { body?: string; submittedAt?: string | null } | null;
  submittedAt?: string | null; expiresAt?: string | null; hidden?: boolean;
};
type Page = { data?: Raw[]; pagination?: { nextCursor?: string | null; hasMore?: boolean } };

const txt = (s: unknown, n: number) => (typeof s === "string" ? s.replace(/\r\n/g, "\n").trim().slice(0, n) : "") || null;
const when = (s?: string | null) => (s && !isNaN(Date.parse(s)) ? new Date(s) : null);
const https = (s?: string | null) => (s && /^https:\/\//.test(s) ? s.slice(0, 1000) : null);
const SITE: Record<string, string> = { airbnb: "Airbnb", booking: "Booking.com", vrbo: "Vrbo", expedia: "Expedia" };
export const siteName = (p: string | null) => SITE[p ?? ""] ?? "the booking site";

async function store(t: Sql, r: Raw, byListing: Map<string, string>): Promise<{ isNew: boolean; id: string } | null> {
  if (r.id == null) return null;
  const role = r.reviewerRole === "host" ? "host" : "guest";
  const listing = r.listingId != null ? String(r.listingId) : null;
  const cats = (r.categories ?? []).filter((c) => c?.category).slice(0, 20)
    .map((c) => ({ category: String(c.category).slice(0, 40), rating: typeof c.rating === "number" ? c.rating : null, comment: txt(c.comment, 2000) }));
  const rating = typeof r.rating === "number" && isFinite(r.rating) ? r.rating : null;
  const [row] = await t<{ id: string; inserted: boolean }[]>`
    insert into reviews (external_id, role, platform, listing_ref, property_id, reservation_ref, confirmation_code, guest_name, guest_avatar, rating, categories,
      public_review, private_feedback, recommended, response, response_at, submitted_at, expires_at, hidden, synced_at)
    values (${String(r.id)}, ${role}, ${r.platform ?? null}, ${listing}, ${listing ? byListing.get(listing) ?? null : null}, ${r.reservationId ?? null},
      ${txt(r.reservationConfirmationCode, 40)}, ${txt(r.guestName, 120)}, ${https(r.guestAvatar)}, ${rating}, ${t.json(cats as never)},
      ${txt(r.publicReview, 10000)}, ${txt(r.privateFeedback, 10000)}, ${r.isRevieweeRecommended ?? null}, ${txt(r.response?.body, 10000)}, ${when(r.response?.submittedAt)},
      ${when(r.submittedAt)}, ${when(r.expiresAt)}, ${!!r.hidden}, now())
    on conflict (external_id) do update set role = excluded.role, platform = excluded.platform, listing_ref = excluded.listing_ref,
      property_id = coalesce(excluded.property_id, reviews.property_id), reservation_ref = excluded.reservation_ref, confirmation_code = excluded.confirmation_code,
      guest_name = coalesce(excluded.guest_name, reviews.guest_name), guest_avatar = coalesce(excluded.guest_avatar, reviews.guest_avatar),
      rating = excluded.rating, categories = excluded.categories, public_review = excluded.public_review, private_feedback = excluded.private_feedback,
      recommended = excluded.recommended,
      -- A reply we just posted may not be on the site's copy yet (Expedia queues it): keep ours until theirs arrives.
      response = coalesce(excluded.response, reviews.response), response_at = coalesce(excluded.response_at, reviews.response_at),
      submitted_at = excluded.submitted_at, expires_at = excluded.expires_at, hidden = excluded.hidden, synced_at = now()
    returning id, (xmax = 0) as inserted`;
  return { isNew: row.inserted, id: row.id };
}

/** Brings in new and changed reviews. `pages` × 100 reviews, newest first. */
export async function syncReviews(accountId: string, pages = 2): Promise<{ reviews: number; added: number }> {
  const a = await requireInbox(accountId);
  const key = (await repullCred(a))!;
  const t = await reviewsDb(accountId);
  const [prev] = await t<{ synced_at: Date | null }[]>`select synced_at from reviews_sync where id = 1`;
  const first = !prev?.synced_at;
  const props = await accountProperties(accountId);
  const byListing = new Map(props.filter((p) => p.repull_id).map((p) => [String(p.repull_id), p.id]));
  let n = 0, added = 0;
  const fresh: { id: string; r: Raw }[] = [];
  try {
    let cursor: string | undefined;
    for (let i = 0; i < (first ? Math.max(pages, 10) : pages); i++) {
      const res = await repull<Page>(key, "GET", "/v1/reviews", { query: { reviewerRole: "all", status: "all", limit: 100, cursor } });
      for (const r of res?.data ?? []) {
        const x = await store(t, r, byListing);
        if (!x) continue;
        n++;
        if (x.isNew) { added++; if (r.reviewerRole !== "host" && !first) fresh.push({ id: x.id, r }); }
      }
      cursor = res?.pagination?.nextCursor ?? undefined;
      if (!res?.pagination?.hasMore || !cursor) break;
    }
    await t`insert into reviews_sync (id, synced_at, error) values (1, now(), null) on conflict (id) do update set synced_at = now(), error = null`;
  } catch (e) {
    await t`insert into reviews_sync (id, synced_at, error) values (1, now(), ${(e as Error).message.slice(0, 300)})
      on conflict (id) do update set synced_at = now(), error = excluded.error`.catch(() => {});
    throw e;
  }
  // Tell the team about new guest reviews (not the history brought in the first time).
  if (fresh.length) {
    const hosts = await hostsOf(accountId);
    for (const { id, r } of fresh.slice(0, 10)) {
      const stars = typeof r.rating === "number" ? ` (${Math.round(r.rating * 10) / 10}★)` : "";
      await send(accountId, hosts, {
        kind: "guest_review", url: `/reviews?r=${id}`, dedupe: `review:${r.id}`,
        title: `New review${stars} from ${txt(r.guestName, 60) ?? "a guest"} on ${siteName(r.platform ?? null)}`, body: (txt(r.publicReview, 160) ?? "No written review."),
      }).catch(() => undefined);
    }
  }
  return { reviews: n, added };
}

/** Maps the booking site's refusals to plain words. */
function explain(e: unknown, site: string): never {
  const code = (e as { code?: string }).code ?? "";
  const msg = (e as Error).message;
  if (/already_replied/.test(code)) throw new HttpError(409, `This review already has a reply on ${site}. Each review can only be answered once.`);
  if (/reply_not_allowed/.test(code)) throw new HttpError(409, `${site} no longer accepts a reply to this review.`);
  if (/review_already_submitted/.test(code)) throw new HttpError(409, `You've already reviewed this guest on ${site}.`);
  if (/review_window_closed/.test(code)) throw new HttpError(409, `The time to review this guest on ${site} has run out.`);
  if (/unsupported_channel|pms_write_unsupported/.test(code)) throw new HttpError(422, `This can't be done from TrustiHost for ${site}. Please use the ${site} app.`);
  if (/listing_inactive/.test(code) || /inactive/i.test(msg)) throw new HttpError(403, "This listing is switched off in TrustiHost's booking-site connection, so nothing was sent.");
  if ((e as HttpError).status === 422) throw new HttpError(422, `${site} didn't accept it: ${msg}`);
  throw e;
}

async function one(accountId: string, id: string) {
  const a = await requireInbox(accountId);
  const t = await reviewsDb(accountId);
  const [r] = await t<{ external_id: string; role: string; platform: string | null; response: string | null; submitted_at: Date | null; expires_at: Date | null; guest_name: string | null }[]>`
    select external_id, role, platform, response, submitted_at, expires_at, guest_name from reviews where id = ${id}`;
  if (!r) throw new HttpError(404, "Review not found.");
  return { key: (await repullCred(a))! as Cred, t, r, site: siteName(r.platform) };
}

/** Posts the host's public reply to a guest's review. */
export async function replyToReview(accountId: string, id: string, message: string, staffName: string, signAs?: string) {
  const { key, t, r, site } = await one(accountId, id);
  if (r.role !== "guest") throw new HttpError(400, "That's your review of a guest. Replies are for reviews guests wrote.");
  if (r.response) throw new HttpError(409, `This review already has a reply on ${site}. Each review can only be answered once.`);
  const body = txt(message, 5000);
  if (!body) throw new HttpError(400, "Please write your reply.");
  let res: { response?: string; status?: string } | undefined;
  try {
    res = await repull(key, "POST", `/v1/reviews/${encodeURIComponent(r.external_id)}/reply`,
      { body: { message: body, ...(r.platform === "vrbo" && txt(signAs, 80) ? { name: txt(signAs, 80) } : {}) }, headers: { "Idempotency-Key": randomUUID() } });
  } catch (e) { explain(e, site); }
  await t`update reviews set response = ${txt(res?.response, 5000) ?? body}, response_at = now(), replied_by = ${staffName}, seen_at = now() where id = ${id}`;
  console.info("review reply posted", id);
  return { queued: res?.status === "queued" };
}

export const CATEGORIES = ["cleanliness", "communication", "respect_house_rules"] as const;
export type GuestReviewIn = { publicReview?: string; privateFeedback?: string; ratings: Partial<Record<(typeof CATEGORIES)[number], number>>; overall?: number; recommended?: boolean | null };

/** Submits the host's review of a guest. Airbnb: written review + 3 category stars + would-host-again (published, final). Vrbo / Expedia: stars only. */
export async function reviewGuest(accountId: string, id: string, x: GuestReviewIn, staffName: string) {
  const { key, t, r, site } = await one(accountId, id);
  if (r.role !== "host") throw new HttpError(400, "That's a guest's review of you. Reply to it instead.");
  if (r.submitted_at) throw new HttpError(409, `You've already reviewed this guest on ${site}.`);
  if (r.expires_at && r.expires_at.getTime() < Date.now()) throw new HttpError(409, `The time to review this guest on ${site} has run out.`);
  const star = (v: unknown) => { const n = Math.trunc(Number(v)); return n >= 1 && n <= 5 ? n : undefined; };
  const cats = CATEGORIES.map((c) => ({ category: c, rating: star(x.ratings?.[c]) })).filter((c) => c.rating) as { category: string; rating: number }[];
  let body: Record<string, unknown>;
  if (r.platform === "airbnb") {
    const pub = txt(x.publicReview, 1000);
    if (!pub) throw new HttpError(400, "Please write your review. Airbnb shows it on the guest's profile.");
    if (cats.length < 3) throw new HttpError(400, "Please give stars for cleanliness, communication and following the house rules.");
    if (typeof x.recommended !== "boolean") throw new HttpError(400, "Please say whether you'd host this guest again.");
    const priv = txt(x.privateFeedback, 1000);
    body = { publicReview: pub, categoryRatings: cats, isRevieweeRecommended: x.recommended, ...(priv ? { privateFeedback: priv } : {}) };
  } else if (r.platform === "vrbo" || r.platform === "expedia") {
    const overall = star(x.overall);
    if (!overall) throw new HttpError(400, "Please give the guest an overall star rating.");
    body = { rating: overall, ...(cats.length ? { categoryRatings: cats } : {}), ...(typeof x.recommended === "boolean" ? { isRevieweeRecommended: x.recommended } : {}) };
  } else throw new HttpError(422, `${site} doesn't let hosts review guests.`);
  try {
    await repull(key, "POST", `/v1/reviews/${encodeURIComponent(r.external_id)}/guest-review`, { body, headers: { "Idempotency-Key": randomUUID() } });
  } catch (e) { explain(e, site); }
  const all = cats.map((c) => c.rating);
  const rating = r.platform === "airbnb" ? Math.round((all.reduce((s, v) => s + v, 0) / all.length) * 10) / 10 : Number(body.rating);
  await t`update reviews set submitted_at = now(), public_review = ${(body.publicReview as string) ?? null}, private_feedback = ${(body.privateFeedback as string) ?? null},
    rating = ${rating}, categories = ${t.json(cats as never)}, recommended = ${typeof x.recommended === "boolean" ? x.recommended : null}, replied_by = ${staffName}
    where id = ${id}`;
  console.info("guest review submitted", id);
  return { ok: true };
}

/** For the sidebar: guest reviews waiting for a reply (last 60 days) + guests you can still review. */
export async function reviewsToDo(accountId: string): Promise<number> {
  const t = await reviewsDb(accountId);
  const [x] = await t<{ n: number }[]>`select count(*)::int as n from reviews where not hidden and (
      (role = 'guest' and response is null and seen_at is null and submitted_at > now() - interval '60 days')
      or (role = 'host' and submitted_at is null and expires_at > now()))`;
  return x.n;
}
