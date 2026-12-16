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
alter table reviews add column if not exists auto_status text;      -- sending | sent | failed | cancelled
alter table reviews add column if not exists auto_error text;
-- Reviews in other languages, translated to English once (lang = the review's language code).
alter table reviews add column if not exists lang text;
alter table reviews add column if not exists public_en text;
alter table reviews add column if not exists private_en text;
alter table reviews add column if not exists translated_at timestamptz;
-- Taken down on the booking site (no longer returned by a full sync): hidden here too; back if it reappears.
alter table reviews add column if not exists removed_at timestamptz;
alter table reviews_sync add column if not exists full_at timestamptz;
create table if not exists review_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  body text not null,
  auto boolean not null default true,  -- used for automatic replies (all templates can be used by hand)
  used int not null default 0,
  last_used timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists review_settings (
  id int primary key default 1,
  auto_on boolean not null default false,
  min_rating int not null default 5,
  delay_minutes int not null default 60,
  sites text[] not null default '{airbnb,booking,vrbo,expedia}',
  enabled_at timestamptz,
  updated_by text,
  updated_at timestamptz
);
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
      hidden = case when reviews.removed_at is not null then false else reviews.hidden end, removed_at = null, translated_at = case when reviews.public_review is distinct from excluded.public_review then null else reviews.translated_at end,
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
  const [prev] = await t<{ synced_at: Date | null; full_at: Date | null }[]>`select synced_at, full_at from reviews_sync where id = 1`;
  const first = !prev?.synced_at;
  // Every 6 hours read every review, so ones the booking site has taken down disappear here too.
  const full = first || !prev?.full_at || Date.now() - prev.full_at.getTime() > 6 * 3600_000;
  const seen = new Set<string>();
  let complete = false;
  const props = await accountProperties(accountId);
  const byListing = new Map(props.filter((p) => p.repull_id).map((p) => [String(p.repull_id), p.id]));
  let n = 0, added = 0;
  const fresh: { id: string; r: Raw }[] = [];
  try {
    let cursor: string | undefined;
    for (let i = 0; i < (full ? 60 : pages); i++) {
      const res = await repull<Page>(key, "GET", "/v1/reviews", { query: { reviewerRole: "all", status: "all", limit: 100, cursor } });
      for (const r of res?.data ?? []) {
        if (r?.id != null) seen.add(String(r.id));
        const x = await store(t, r, byListing);
        if (!x) continue;
        n++;
        if (x.isNew) { added++; if (r.reviewerRole !== "host" && !first) fresh.push({ id: x.id, r }); }
      }
      cursor = res?.pagination?.nextCursor ?? undefined;
      if (!res?.pagination?.hasMore || !cursor) { complete = true; break; }
    }
    // Only after reading every page (and getting some back): anything we have that the site no longer lists was taken down.
    if (full && complete && seen.size) {
      await t`update reviews set hidden = true, removed_at = now() where removed_at is null and not hidden and submitted_at is not null and not (external_id = any(${[...seen]}))`;
      await t`insert into reviews_sync (id, full_at) values (1, now()) on conflict (id) do update set full_at = now()`;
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
  try { await runAutoReplies(accountId); } catch (e) { console.error("auto review replies failed", e); }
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

/* ---------- Templates and automatic replies ---------- */

export type Settings = { auto_on: boolean; min_rating: number; delay_minutes: number; sites: string[]; enabled_at: Date | null; updated_by: string | null; updated_at: Date | null };
export type Template = { id: string; name: string; body: string; auto: boolean; used: number; last_used: Date | null };
export const SITES = ["airbnb", "booking", "vrbo", "expedia"] as const;
export const DELAYS = [0, 60, 180, 720, 1440] as const;
const SUGGESTED: [string, string][] = [
  ["Warm thank you", "Thank you so much, {first_name}! We're delighted you enjoyed your stay at {listing}. You're welcome back any time."],
  ["Short and sweet", "Thanks for the lovely review, {first_name}! It was a pleasure hosting you, and we hope to see you again soon."],
  ["Come back soon", "Thank you, {first_name}, for staying with us and for taking the time to leave a review. We'd love to welcome you back to {listing} on your next trip!"],
];

/** Auto-reply settings and templates. Suggested templates are added the first time, so there's something to start from. */
export async function autoSettings(accountId: string): Promise<{ settings: Settings; templates: Template[] }> {
  const t = await reviewsDb(accountId);
  await t`insert into review_settings (id) values (1) on conflict (id) do nothing`;
  const [settings] = await t<Settings[]>`select auto_on, min_rating, delay_minutes, sites, enabled_at, updated_by, updated_at from review_settings where id = 1`;
  let templates = await t<Template[]>`select id, name, body, auto, used, last_used from review_templates order by created_at, name`;
  if (!templates.length && !settings.updated_at) {
    for (const [name, body] of SUGGESTED) await t`insert into review_templates (name, body) values (${name}, ${body})`;
    await t`update review_settings set updated_at = now() where id = 1`;
    templates = await t<Template[]>`select id, name, body, auto, used, last_used from review_templates order by created_at, name`;
  }
  return { settings, templates };
}

export async function saveSettings(accountId: string, x: { auto_on?: boolean; min_rating?: number; delay_minutes?: number; sites?: string[] }, staffName: string) {
  const t = await reviewsDb(accountId);
  const { settings: cur, templates } = await autoSettings(accountId);
  const on = typeof x.auto_on === "boolean" ? x.auto_on : cur.auto_on;
  const min = x.min_rating === 4 || x.min_rating === 5 ? x.min_rating : cur.min_rating;
  const delay = (DELAYS as readonly number[]).includes(Number(x.delay_minutes)) ? Number(x.delay_minutes) : cur.delay_minutes;
  const sites = Array.isArray(x.sites) ? x.sites.filter((s) => (SITES as readonly string[]).includes(s)) : cur.sites;
  if (on && !templates.some((tp) => tp.auto)) throw new HttpError(400, "Tick “Use for automatic replies” on at least one template first.");
  if (on && !sites.length) throw new HttpError(400, "Choose at least one booking site to reply on.");
  // Turning it on only covers reviews written from now on, so it never answers the whole back catalogue at once.
  await t`update review_settings set auto_on = ${on}, min_rating = ${min}, delay_minutes = ${delay}, sites = ${sites},
    enabled_at = case when ${on} and not auto_on then now() when not ${on} then null else enabled_at end, updated_by = ${staffName}, updated_at = now() where id = 1`;
  return autoSettings(accountId);
}

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, n) : "");
export async function saveTemplate(accountId: string, id: string | null, x: { name?: string; body?: string; auto?: boolean }) {
  const t = await reviewsDb(accountId);
  const name = clip(x.name, 60), body = clip(x.body, 2000);
  if (!name) throw new HttpError(400, "Please give the template a name.");
  if (!body) throw new HttpError(400, "Please write the reply.");
  const bad = body.match(/\{(?!first_name\}|guest_name\}|listing\}|site\})[^}]*\}/);
  if (bad) throw new HttpError(400, `${bad[0]} isn't a detail the app can fill in. Use {first_name}, {guest_name}, {listing} or {site}.`);
  if (id) {
    const r = await t`update review_templates set name = ${name}, body = ${body}, auto = ${x.auto !== false} where id = ${id}`;
    if (!r.count) throw new HttpError(404, "Template not found.");
  } else {
    const [{ n }] = await t<{ n: number }[]>`select count(*)::int as n from review_templates`;
    if (n >= 30) throw new HttpError(400, "You can keep up to 30 templates.");
    await t`insert into review_templates (name, body, auto) values (${name}, ${body}, ${x.auto !== false})`;
  }
  return autoSettings(accountId);
}

export async function deleteTemplate(accountId: string, id: string) {
  const t = await reviewsDb(accountId);
  await t`delete from review_templates where id = ${id}`;
  // No automatic templates left: switch automatic replies off rather than leave them on with nothing to send.
  const [{ n }] = await t<{ n: number }[]>`select count(*)::int as n from review_templates where auto`;
  if (!n) await t`update review_settings set auto_on = false, enabled_at = null where id = 1`;
  return autoSettings(accountId);
}

/** Fills in a template's details. A missing name drops cleanly ("Thank you, {first_name}!" → "Thank you!"). */
export function fillTemplate(body: string, r: { guest_name: string | null; property: string | null; platform: string | null }) {
  const first = (r.guest_name ?? "").trim().split(/\s+/)[0] ?? "";
  return (first ? body : body.replace(/,\s*\{(first_name|guest_name)\}\s*,/g, ""))
    .replace(/\{first_name\}/g, first).replace(/\{guest_name\}/g, (r.guest_name ?? "").trim())
    .replace(/\{listing\}/g, r.property ?? "our place").replace(/\{site\}/g, siteName(r.platform))
    .replace(/[ \t]+([,.!?])/g, "$1").replace(/,(\s*,)+/g, ",").replace(/,([!.?])/g, "$1").replace(/[ \t]{2,}/g, " ").trim();
}

type Row = { id: string; external_id: string; platform: string | null; rating: number | null; categories: { rating: number | null }[]; private_feedback: string | null;
  response: string | null; hidden: boolean; submitted_at: Date | null; auto_status: string | null; guest_name: string | null; property_id: string | null };

/** Why a guest review would (not) get an automatic reply. null = it will. */
export function autoSkip(r: Omit<Row, "id" | "external_id" | "guest_name" | "property_id">, s: Settings): string | null {
  if (!s.auto_on || !s.enabled_at) return "Automatic replies are off";
  if (r.response) return "Already replied";
  if (r.hidden) return "Hidden";
  if (!r.submitted_at || r.submitted_at < s.enabled_at) return "Written before automatic replies were turned on";
  if (!s.sites.includes(r.platform ?? "")) return `Not set to reply on ${siteName(r.platform)}`;
  if (r.rating == null || r.rating < s.min_rating) return "Rating too low for an automatic reply";
  if ((r.categories ?? []).some((c) => typeof c.rating === "number" && c.rating <= 3)) return "A score of 3★ or less: reply yourself";
  if (r.private_feedback) return "The guest left you a private note: reply yourself";
  if (r.auto_status === "cancelled") return "You cancelled the automatic reply";
  if (r.auto_status === "failed") return "The automatic reply didn't go through";
  return null;
}

/** Sends due automatic replies. Safe to run from several places at once: each review is claimed before sending. */
export async function runAutoReplies(accountId: string): Promise<number> {
  const a = await requireInbox(accountId);
  const t = await reviewsDb(accountId);
  const { settings: s, templates } = await autoSettings(accountId);
  if (!s.auto_on || !s.enabled_at) return 0;
  const pool = templates.filter((x) => x.auto);
  if (!pool.length) return 0;
  const due = await t<(Row & { categories: { rating: number | null }[] })[]>`
    select id, external_id, platform, rating::float as rating, categories, private_feedback, response, hidden, submitted_at, auto_status, guest_name, property_id
    from reviews where role = 'guest' and response is null and not hidden and auto_status is null
      and submitted_at >= ${s.enabled_at} and submitted_at <= now() - make_interval(mins => ${s.delay_minutes})
    order by submitted_at limit 20`;
  const key = (await repullCred(a))!;
  const names = new Map((await accountProperties(accountId)).map((p) => [p.id, p.name]));
  let sent = 0;
  for (const r of due) {
    if (autoSkip(r, s)) continue;
    const [claim] = await t`update reviews set auto_status = 'sending' where id = ${r.id} and auto_status is null and response is null returning id`;
    if (!claim) continue;
    // Least recently used template, so replies vary.
    // No guest name from the site: prefer a template that doesn't use it, so the reply reads naturally.
    const noName = !(r.guest_name ?? "").trim();
    const [tp] = await t<Template[]>`select id, name, body, auto, used, last_used from review_templates where auto
      order by ${noName ? t`(body like '%{first_name}%' or body like '%{guest_name}%')` : t`false`}, last_used asc nulls first, random() limit 1`;
    if (!tp) { await t`update reviews set auto_status = null where id = ${r.id}`; break; }
    const text = fillTemplate(tp.body, { guest_name: r.guest_name, property: r.property_id ? names.get(r.property_id) ?? null : null, platform: r.platform });
    try {
      const res = await repull<{ response?: string }>(key, "POST", `/v1/reviews/${encodeURIComponent(r.external_id)}/reply`,
        { body: { message: text }, headers: { "Idempotency-Key": `auto-reply-${r.id}` } });
      await t`update reviews set response = ${clip(res?.response, 5000) || text}, response_at = now(), replied_by = 'Auto-reply', auto_status = 'sent', auto_error = null where id = ${r.id}`;
      await t`update review_templates set used = used + 1, last_used = now() where id = ${tp.id}`;
      sent++;
    } catch (e) {
      const code = (e as { code?: string }).code ?? "";
      // The site or connection was briefly unavailable (nothing was posted): try again on the next run. The same key stops a double reply.
      if (!code && (e as HttpError).status === 502) { await t`update reviews set auto_status = null where id = ${r.id}`; continue; }
      const why = /already_replied/.test(code) ? "It already had a reply on the site." : /reply_not_allowed/.test(code) ? "The site no longer accepts a reply." : (e as Error).message;
      await t`update reviews set auto_status = 'failed', auto_error = ${why.slice(0, 300)} where id = ${r.id}`;
      console.warn("auto review reply failed", r.id, why);
    }
  }
  if (sent) console.info(`auto review replies sent: ${sent}`);
  return sent;
}

/** Stops the automatic reply for one review (to write your own). */
export async function cancelAutoReply(accountId: string, id: string) {
  const t = await reviewsDb(accountId);
  const r = await t`update reviews set auto_status = 'cancelled' where id = ${id} and role = 'guest' and response is null and auto_status is null`;
  if (!r.count) throw new HttpError(409, "This review has no automatic reply waiting.");
  return { ok: true };
}

/** Most English reviews are obvious; only the rest go to the AI. */
const looksEnglish = (t: string) => {
  const w = t.toLowerCase().match(/[a-zà-ÿ']+/g) ?? [];
  if (!w.length) return true;
  if (/[^\x00-\x7F‘’“”–—…£€é]/.test(t.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ""))) return false;
  const common = new Set(["the", "and", "was", "we", "a", "to", "is", "it", "great", "very", "place", "stay", "host", "would", "of", "in", "for", "with", "clean", "nice", "good", "i", "our", "you", "everything", "location", "lovely", "recommend"]);
  return w.filter((x) => common.has(x)).length / w.length >= 0.12 || w.length < 3;
};

/** Translates reviews written in other languages to English (a few at a time), so hosts can read every review. */
export async function translateReviews(accountId: string, limit = 12) {
  const t = await reviewsDb(accountId);
  const rows = await t<{ id: string; public_review: string | null; private_feedback: string | null }[]>`
    select id, public_review, private_feedback from reviews where translated_at is null and (coalesce(public_review, '') <> '' or coalesce(private_feedback, '') <> '')
    order by submitted_at desc nulls last limit ${limit}`;
  const todo: { id: string; i: number; field: "public" | "private" }[] = [];
  const texts: string[] = [];
  for (const r of rows) {
    const pub = r.public_review?.trim() ?? "", pri = r.private_feedback?.trim() ?? "";
    if ((!pub || looksEnglish(pub)) && (!pri || looksEnglish(pri))) { await t`update reviews set lang = 'en', translated_at = now() where id = ${r.id}`; continue; }
    if (pub) { todo.push({ id: r.id, i: texts.length, field: "public" }); texts.push(pub); }
    if (pri) { todo.push({ id: r.id, i: texts.length, field: "private" }); texts.push(pri); }
  }
  if (!texts.length) return;
  const { toEnglish } = await import("./ai");
  const out = await toEnglish(texts);
  if (!out) return;
  for (const id of new Set(todo.map((x) => x.id))) {
    const mine = todo.filter((x) => x.id === id);
    const pub = mine.find((x) => x.field === "public"), pri = mine.find((x) => x.field === "private");
    const lang = out[(pub ?? pri)!.i].lang || "en";
    const en = (x?: { i: number }) => (x && out[x.i].lang !== "en" && out[x.i].english ? out[x.i].english.slice(0, 8000) : null);
    await t`update reviews set lang = ${lang}, public_en = ${en(pub)}, private_en = ${en(pri)}, translated_at = now() where id = ${id}`;
  }
}
