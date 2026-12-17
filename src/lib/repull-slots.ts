import { db } from "./db";
import { billedCounts, getAccount, paidForBookingSites, syncAccount, type Account } from "./billing";
import { channelDb } from "./channels";
import { hostsOf, send } from "./notifications";
import { keyInfo, platformKey, repull, repullCred, syncListings, type Cred } from "./repull";
import { decrypt } from "./crypto";

/**
 * Keeps each host's ACTIVE Repull listings in line with what they pay TrustiHost for.
 *
 * Repull bills TrustiHost per active listing, and every host's sub-workspace counts toward TrustiHost's one plan. Listings
 * past a plan are "held back" (connected, but not served) until someone switches them on with POST /v1/listings/status,
 * and switched-off listings cost nothing. So for every host we:
 *  - work out how many listings they pay for (their slots),
 *  - switch on held-back listings while they have free slots,
 *  - switch off listings beyond their slots (the ones with no upcoming bookings first), pausing them in TrustiHost too so
 *    they aren't billed, and switch them back on as soon as the host pays for more,
 *  - tell the TrustiHost owner if Repull itself refuses (the plan's cap or the spending cap), with Repull's upgrade link.
 * TrustiHost's own account (Repull's main workspace) and hosts on their own Repull key are only counted, never changed.
 */

const SCHEMA = `
alter table accounts add column if not exists repull_on int;
alter table accounts add column if not exists repull_slots int;
alter table accounts add column if not exists repull_paused int not null default 0;
alter table accounts add column if not exists repull_cap_error text;
alter table accounts add column if not exists repull_slots_at timestamptz;
alter table properties add column if not exists repull_held boolean not null default false;
create table if not exists repull_choices (
  account_id uuid not null,
  repull_id text not null,
  choice text not null,               -- on | off: what the host picked (no row: TrustiHost decides)
  updated_at timestamptz not null default now(),
  primary key (account_id, repull_id)
);
`;
let ready: Promise<void> | null = null;
async function sdb() {
  const s = await db();
  if (!ready) ready = s.unsafe(SCHEMA).then(() => undefined).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}


/**
 * How many Repull listings this host may have switched on: the listings they chose to pay for (homes + duplicates + rooms),
 * or what Stripe is really charging them if that's more, less any live listings that aren't on Repull.
 * Null means no limit (TrustiHost's own account).
 */
export async function repullSlots(a: Account): Promise<number | null> {
  if (a.is_owner) return null;
  // Not paid (free, card not taken yet, cancelled, unpaid): nothing stays switched on, so it costs TrustiHost nothing.
  if (!paidForBookingSites(a)) return 0;
  const s = await sdb();
  const chose = Math.max(1, a.paid_homes ?? 0) + (a.paid_dups ?? 0) + (a.paid_rooms ?? 0);
  const b = await billedCounts(a);
  const total = Math.max(chose, b.homes + b.dups + b.rooms);
  const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from properties where account_id = ${a.id} and active and repull_id is null`;
  return Math.max(0, total - n);
}

type Row = { id?: string | number; name?: string | null; status?: string | null; inactiveReason?: string | null };
type Page = { data?: Row[]; pagination?: { nextCursor?: string | null; hasMore?: boolean } };
/**
 * Listings switched off or removed in Repull are left off the Calendar (kept, not deleted: they come back if switched on).
 * Only when Repull returned some live listings, so a failed read never hides everything.
 */
async function markOff(accountId: string, live: Set<string>) {
  if (!live.size) return;
  const s = await db();
  await s`update properties set repull_off = not (repull_id = any(${[...live]})) where account_id = ${accountId} and repull_id is not null
    and repull_off is distinct from not (repull_id = any(${[...live]}))`;
}

async function list(cred: Cred, status?: "inactive") {
  const out: Row[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 40; i++) {
    const p = await repull<Page>(cred, "GET", "/v1/listings", { query: { limit: 100, cursor, ...(status ? { status } : {}) } });
    out.push(...(p.data ?? []));
    cursor = p.pagination?.nextCursor ?? undefined;
    if (!p.pagination?.hasMore || !cursor) break;
  }
  return out;
}

type Upgrade = { plan?: string; checkout_url?: string; contact_email?: string };
class CapError extends Error { constructor(message: string, public upgrade?: Upgrade) { super(message); } }

async function setActive(cred: Cred, ids: string[], active: boolean) {
  for (let i = 0; i < ids.length; i += 500) {
    try {
      await repull(cred, "POST", "/v1/listings/status", { body: { listingIds: ids.slice(i, i + 500), active } });
    } catch (e) {
      const err = e as Error & { status?: number; code?: string };
      if (active && /listings_limit_exceeded|spend_cap|billing_required|credits_exhausted|status 402/i.test(`${err.code ?? ""} ${err.message}`)) throw new CapError(err.message);
      throw e;
    }
  }
}

export type SlotResult = { slots: number | null; on: number; switchedOn: number; switchedOff: number; paused: number; capError: string | null };

/** Brings one host's Repull listings in line with their slots. Safe to run often: it only calls Repull when something must change. */
export async function balanceRepull(accountId: string, cred?: Cred): Promise<SlotResult | null> {
  const raw = await getAccount(accountId);
  if (!raw) return null;
  // Ask Stripe for the latest status first (at most every 15 minutes), so a host who cancelled and never came back
  // is noticed here and their listings are switched off, rather than staying on at TrustiHost's cost.
  const a = await syncAccount(raw);
  const key = cred ?? (await repullCred(a));
  if (!key) return null;
  const s = await sdb();
  const slots = await repullSlots(a);

  // Only hosts on TrustiHost's platform key, in their own sub-workspace, are balanced. TrustiHost's own account and hosts
  // who pay Repull themselves (their own key) are just counted.
  const managed = !a.is_owner && !decrypt(a.repull_api_key_enc)?.trim() && !!key.ws;
  if (!managed) {
    const active = await list(key);
    const n = active.filter((r) => r.id !== undefined && r.status !== "archived").length;
    await markOff(accountId, new Set(active.filter((r) => r.id !== undefined && r.status !== "archived").map((r) => String(r.id))));
    await s`update accounts set repull_on = ${n}, repull_slots = ${a.is_owner ? null : slots}, repull_paused = 0, repull_cap_error = null, repull_slots_at = now() where id = ${accountId}`;
    return { slots: null, on: n, switchedOn: 0, switchedOff: 0, paused: 0, capError: null };
  }

  const [activeRows, inactiveRows] = await Promise.all([list(key), list(key, "inactive")]);
  const on = new Set(activeRows.filter((r) => r.id !== undefined && r.status !== "archived").map((r) => String(r.id)));
  // Held back by the plan, or switched off by us earlier. Listings unlisted on Airbnb itself are left alone.
  const off = inactiveRows.filter((r) => r.id !== undefined && r.status !== "archived" && r.inactiveReason !== "unlisted_on_airbnb").map((r) => String(r.id));

  const props = await s<{ id: string; repull_id: string; active: boolean; repull_held: boolean; created_at: Date }[]>`
    select id, repull_id, active, repull_held, created_at from properties where account_id = ${accountId} and repull_id is not null`;
  const byRid = new Map(props.map((p) => [p.repull_id, p]));
  // Listings the host switched off (here, or in TrustiHost's listings) shouldn't cost anything either.
  const choices = await s<{ repull_id: string; choice: string }[]>`select repull_id, choice from repull_choices where account_id = ${accountId}`;
  const picked = new Set(choices.filter((c) => c.choice === "on").map((c) => c.repull_id));
  const hostOff = new Set([...props.filter((p) => !p.active && !p.repull_held).map((p) => p.repull_id), ...choices.filter((c) => c.choice === "off").map((c) => c.repull_id)]);

  const t = await channelDb(accountId).catch(() => null);
  const upcoming = new Map<string, number>();
  if (t) {
    const rows = await t<{ property_id: string; n: number }[]>`
      select property_id::text, count(*)::int as n from bookings where kind = 'booking' and check_out >= current_date group by property_id`.catch(() => []);
    for (const r of rows) upcoming.set(r.property_id, r.n);
  }

  // Who keeps a slot: the listings the host picked, then upcoming bookings, then listings already on, then the oldest.
  const want = [...on, ...off].filter((id) => !hostOff.has(id));
  const rank = (id: string) => { const p = byRid.get(id); return [picked.has(id) ? 0 : 1, -(p ? upcoming.get(p.id) ?? 0 : 0), on.has(id) ? 0 : 1, p ? +p.created_at : Number.MAX_SAFE_INTEGER, id] as const; };
  want.sort((x, y) => { const p = rank(x), q = rank(y); for (let i = 0; i < 5; i++) if (p[i] !== q[i]) return p[i] < q[i] ? -1 : 1; return 0; });
  const keep = new Set(slots === null ? want : want.slice(0, slots));

  const toOff = [...on].filter((id) => !keep.has(id));
  let toOn = [...keep].filter((id) => !on.has(id));
  let capError: string | null = null;

  if (toOff.length) await setActive(key, toOff, false);
  if (toOn.length) {
    try { await setActive(key, toOn, true); }
    catch (e) {
      if (!(e instanceof CapError)) throw e;
      // Repull's own plan is full: switch on as many as it allows, one at a time.
      capError = e.message;
      const done: string[] = [];
      for (const id of toOn) { try { await setActive(key, [id], true); done.push(id); } catch (x) { if (x instanceof CapError) break; throw x; } }
      toOn = done;
    }
  }

  // Mirror it in TrustiHost: paused listings aren't live (so they aren't billed); unpaused ones come straight back.
  const nowOn = new Set([...[...on].filter((id) => !toOff.includes(id)), ...toOn]);
  const pause = props.filter((p) => p.active && !nowOn.has(p.repull_id) && (toOff.includes(p.repull_id) || off.includes(p.repull_id))).map((p) => p.id);
  const resume = props.filter((p) => p.repull_held && nowOn.has(p.repull_id)).map((p) => p.id);
  await markOff(accountId, nowOn);
  if (pause.length) await s`update properties set active = false, repull_held = true where id = any(${pause})`;
  if (resume.length) await s`update properties set active = true, repull_held = false where id = any(${resume})`;
  const paused = [...off, ...toOff].filter((id) => !nowOn.has(id) && !hostOff.has(id)).length;

  const [prev] = await s<{ repull_paused: number; repull_cap_error: string | null }[]>`select repull_paused, repull_cap_error from accounts where id = ${accountId}`;
  await s`update accounts set repull_on = ${nowOn.size}, repull_slots = ${slots}, repull_paused = ${paused}, repull_cap_error = ${capError}, repull_slots_at = now() where id = ${accountId}`;

  // Tell the host when more of their listings get paused, so they can pay for them.
  if (paused > (prev?.repull_paused ?? 0) && slots === 0 && !paidForBookingSites(a)) {
    await send(accountId, await hostsOf(accountId), {
      kind: "repull_paused", title: "Booking sites paused",
      body: "Your TrustiHost subscription isn't active, so your listings no longer sync with Airbnb, Booking.com and Vrbo. Your bookings and data are kept. Restart your subscription in Billing and they switch back on straight away.",
      url: "/staff/billing", dedupe: `repull_ended:${new Date().toISOString().slice(0, 10)}`,
    }).catch(() => {});
  } else if (paused > (prev?.repull_paused ?? 0)) {
    await send(accountId, await hostsOf(accountId), {
      kind: "repull_paused", title: `${paused} listing${paused === 1 ? "" : "s"} paused`,
      body: `You have more listings connected than your plan covers (${slots ?? 0}). ${paused === 1 ? "It isn't" : "They aren't"} syncing with the booking sites. Tap "Add to my plan" next to it in Integrations, or choose which listings stay live, to switch ${paused === 1 ? "it" : "them"} back on.`,
      url: "/staff/integrations#live-listings", dedupe: `repull_paused:${paused}`,
    }).catch(() => {});
  }
  // Tell TrustiHost's owner when Repull itself refuses (plan or spending cap).
  if (capError && !prev?.repull_cap_error) await tellOwner(`Repull refused to switch on listings for ${a.name}`, `${capError} Upgrade or raise the spending cap at repull.dev/dashboard/billing.`).catch(() => {});

  return { slots, on: nowOn.size, switchedOn: toOn.length, switchedOff: toOff.length, paused, capError };
}

async function tellOwner(title: string, body: string) {
  const s = await db();
  const [o] = await s<{ id: string }[]>`select id from accounts where is_owner order by created_at limit 1`;
  if (o) await send(o.id, await hostsOf(o.id), { kind: "repull_cap", title, body, url: "/owner", dedupe: `repull_cap:${new Date().toISOString().slice(0, 10)}` });
}

/** Repull bills in US dollars: today's rate from the European Central Bank (via Frankfurter, free, no key), kept for 12 hours.
 *  If it can't be reached, USD_TO_GBP from the environment, or 0.75. */
let fxCache: { rate: number; at: number } | null = null;
async function usdToGbp(): Promise<{ rate: number; live: boolean }> {
  if (fxCache && Date.now() - fxCache.at < 12 * 3600_000) return { rate: fxCache.rate, live: true };
  try {
    const r = await fetch("https://api.frankfurter.app/latest?from=USD&to=GBP", { signal: AbortSignal.timeout(4000), cache: "no-store" });
    const rate = Number(((await r.json()) as { rates?: { GBP?: number } }).rates?.GBP);
    if (r.ok && rate > 0.3 && rate < 2) { fxCache = { rate, at: Date.now() }; return { rate, live: true }; }
  } catch { /* fall back below */ }
  const env = Number(process.env.USD_TO_GBP);
  return { rate: env > 0.3 && env < 2 ? env : 0.75, live: false };
}

/** Every host's Repull listings switched on against their slots, for the Owner Portal. */
export async function repullOverview() {
  const s = await sdb();
  const rows = await s<{ id: string; name: string; is_owner: boolean; repull_on: number | null; repull_slots: number | null; repull_paused: number; repull_cap_error: string | null; repull_slots_at: Date | null }[]>`
    select id, name, is_owner, repull_on, repull_slots, repull_paused, repull_cap_error, repull_slots_at from accounts where repull_on is not null order by is_owner desc, name`;
  const on = rows.reduce((t, r) => t + (r.repull_on ?? 0), 0);
  // Repull Starter: $99 a month with 10 listings included, then $5 a listing (repull.dev/pricing, Dec 2026).
  const costUsd = 99 + Math.max(0, on - 10) * 5;
  const fx = await usdToGbp();
  // Which key is in use, and how many listings Repull itself has under it (TrustiHost's own workspace).
  const key = await keyInfo();
  let keyListings: number | null = null, keyError: string | null = null;
  const pk = await platformKey();
  if (pk) {
    try { keyListings = (await list({ key: pk, ws: null })).filter((r) => r.status !== "archived").length; }
    catch (e) { keyError = (e as Error).message.slice(0, 200); }
  }
  const [{ n: hostWorkspaces }] = await s<{ n: number }[]>`select count(*)::int as n from accounts where repull_workspace_id is not null`;
  return { key, keyListings, keyError, hostWorkspaces, hosts: rows, on, costGbp: Math.round(costUsd * fx.rate), fxRate: fx.rate, fxLive: fx.live, paid: rows.filter((r) => !r.is_owner).reduce((t, r) => t + (r.repull_slots ?? 0), 0), paused: rows.reduce((t, r) => t + r.repull_paused, 0), costUsd,
    capError: rows.find((r) => r.repull_cap_error)?.repull_cap_error ?? null };
}

/* ---------- the host picks which listings are live ---------- */

export type LiveRow = { id: string; name: string; on: boolean; choice: "on" | "off" | null; upcoming: number; reason: string | null };
/** Every listing on the host's booking-site connection, whether it's live, and what they picked. */
export async function liveListings(accountId: string) {
  const a = await getAccount(accountId);
  if (!a) return null;
  const key = await repullCred(a);
  if (!key) return { managed: false, slots: null, rows: [] as LiveRow[] };
  const s = await sdb();
  const managed = !a.is_owner && !decrypt(a.repull_api_key_enc)?.trim() && !!key.ws;
  const slots = managed ? await repullSlots(a) : null;
  const [activeRows, inactiveRows] = await Promise.all([list(key), managed ? list(key, "inactive") : Promise.resolve([] as Row[])]);
  const choices = new Map((await s<{ repull_id: string; choice: "on" | "off" }[]>`select repull_id, choice from repull_choices where account_id = ${accountId}`).map((c) => [c.repull_id, c.choice]));
  const props = await s<{ id: string; repull_id: string; name: string }[]>`select id, repull_id, name from properties where account_id = ${accountId} and repull_id is not null`;
  const byRid = new Map(props.map((p) => [p.repull_id, p]));
  const t = await channelDb(accountId).catch(() => null);
  const upcoming = new Map<string, number>();
  if (t) for (const r of await t<{ property_id: string; n: number }[]>`select property_id::text, count(*)::int as n from bookings where kind = 'booking' and check_out >= current_date group by property_id`.catch(() => [])) upcoming.set(r.property_id, r.n);
  const row = (r: Row, on: boolean): LiveRow => {
    const id = String(r.id), p = byRid.get(id);
    return { id, name: p?.name || r.name || `Listing ${id}`, on, choice: choices.get(id) ?? null, upcoming: p ? upcoming.get(p.id) ?? 0 : 0,
      reason: on ? null : r.inactiveReason === "unlisted_on_airbnb" ? "Unlisted on Airbnb" : r.inactiveReason === "plan_limit" ? "Over your plan"
        // Switched off by TrustiHost because the plan was full (not by the host): it can be added to the plan.
        : r.inactiveReason === "deactivated" ? (choices.get(id) === "off" ? "Switched off" : "Over your plan") : choices.get(id) === "off" ? "Switched off" : null };
  };
  const rows = [...activeRows.filter((r) => r.id !== undefined && r.status !== "archived").map((r) => row(r, true)),
    ...inactiveRows.filter((r) => r.id !== undefined && r.status !== "archived").map((r) => row(r, false))].sort((x, y) => Number(y.on) - Number(x.on) || x.name.localeCompare(y.name));
  return { managed, slots, rows };
}

/** The host picks a listing to keep live ("on"), to switch off ("off"), or leaves it to TrustiHost (null). Applied straight away. */
export async function chooseLive(accountId: string, repullId: string, choice: "on" | "off" | null) {
  const s = await sdb();
  if (!/^[\w-]{1,64}$/.test(repullId)) throw new Error("Unknown listing.");
  if (choice === "on") {
    const a = await getAccount(accountId);
    const slots = a ? await repullSlots(a) : 0;
    const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from repull_choices where account_id = ${accountId} and choice = 'on' and repull_id <> ${repullId}`;
    if (slots !== null && n >= slots) throw Object.assign(new Error(`You pay for ${slots} listing${slots === 1 ? "" : "s"} and have already picked ${n}. Switch one off first, or tap Add to my plan.`), { status: 400 });
  }
  if (choice) await s`insert into repull_choices (account_id, repull_id, choice) values (${accountId}, ${repullId}, ${choice})
    on conflict (account_id, repull_id) do update set choice = excluded.choice, updated_at = now()`;
  else await s`delete from repull_choices where account_id = ${accountId} and repull_id = ${repullId}`;
  return balanceRepull(accountId);
}


/**
 * Listings on the host's connected booking sites that aren't in TrustiHost yet (just created, just imported by a sign-in,
 * or switched off in Repull, e.g. unlisted on Airbnb). The host adds each with one tap.
 */
export async function waitingListings(accountId: string) {
  const a = await getAccount(accountId);
  const key = a ? await repullCred(a) : null;
  if (!a || !key) return [] as { id: string; name: string; active: boolean; reason: string | null }[];
  const s = await sdb();
  const have = new Set((await s<{ repull_id: string }[]>`select repull_id from properties where account_id = ${accountId} and repull_id is not null and active`).map((r) => r.repull_id));
  const [on, off] = await Promise.all([list(key), list(key, "inactive").catch(() => [] as Row[])]);
  const out = new Map<string, { id: string; name: string; active: boolean; reason: string | null }>();
  for (const [rows, active] of [[on, true], [off, false]] as const) for (const r of rows) {
    if (r.id === undefined || r.status === "archived") continue;
    const id = String(r.id);
    if (have.has(id) || out.has(id)) continue;
    out.set(id, { id, name: r.name || `Listing ${id}`, active,
      reason: active ? null : r.inactiveReason === "unlisted_on_airbnb" ? "Unlisted on Airbnb" : r.inactiveReason === "plan_limit" ? "Over your plan" : "Switched off" });
  }
  return [...out.values()].sort((x, y) => x.name.localeCompare(y.name));
}

/** Adds one waiting listing: switched on (within the plan for hosts) and brought into TrustiHost with its photos and details. */
export async function addWaiting(accountId: string, repullId: string) {
  if (!/^[\w-]{1,64}$/.test(repullId)) throw Object.assign(new Error("Unknown listing."), { status: 400 });
  const a = await getAccount(accountId);
  const key = a ? await repullCred(a) : null;
  if (!a || !key) throw Object.assign(new Error("Connect your booking sites first."), { status: 400 });
  const s = await sdb();
  await s`update properties set active = true where account_id = ${accountId} and repull_id = ${repullId}`;
  const managed = !a.is_owner && !decrypt(a.repull_api_key_enc)?.trim() && !!key.ws;
  if (managed) await chooseLive(accountId, repullId, "on");
  else {
    await s`delete from repull_choices where account_id = ${accountId} and repull_id = ${repullId} and choice = 'off'`;
    await repull(key, "POST", "/v1/listings/status", { body: { listingIds: [repullId], active: true } });
  }
  await syncListings(accountId, key);
}


/**
 * Takes a listing off TrustiHost for any account (hosts and the TrustiHost team alike): switched off on every booking site,
 * hidden in TrustiHost (its past bookings are kept). Hosts on TrustiHost's plan go through their live choices; accounts
 * with no limit switch it off directly.
 */
export async function removeListing(accountId: string, repullId: string) {
  if (!/^[\w-]{1,64}$/.test(repullId)) throw Object.assign(new Error("Unknown listing."), { status: 400 });
  const a = await getAccount(accountId);
  const key = a ? await repullCred(a) : null;
  if (!a || !key) throw Object.assign(new Error("Connect your booking sites first."), { status: 400 });
  const s = await sdb();
  const managed = !a.is_owner && !decrypt(a.repull_api_key_enc)?.trim() && !!key.ws;
  if (managed) await chooseLive(accountId, repullId, "off");
  else {
    await s`insert into repull_choices (account_id, repull_id, choice) values (${accountId}, ${repullId}, 'off')
      on conflict (account_id, repull_id) do update set choice = 'off', updated_at = now()`;
    await repull(key, "POST", "/v1/listings/status", { body: { listingIds: [repullId], active: false } });
  }
  await s`update properties set active = false where account_id = ${accountId} and repull_id = ${repullId}`;
}
