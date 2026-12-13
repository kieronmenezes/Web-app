import { after } from "next/server";
import { db } from "./db";
import { accountProperties, channelDb } from "./channels";
import { monthBills } from "./bills";
import { connections } from "./banking";
import { getAccount } from "./billing";
import { inboxDb, inboxEnabled } from "./inbox";
import { rawProfile, replyKnowledge } from "./property-profile-server";
import { reviewsToDo } from "./reviews";
import { homeLocation } from "./local-guide";
import { repeatQuestions, aiConfigured } from "./ai";
import { addDays } from "./home";
import { plans } from "./best-bookings";
import type { Staff } from "./auth";

/**
 * Suggestions on Home: things worth doing next, each with why, what's at stake and a button to fix it. Most are instant
 * checks on the host's own data; one comes from TrustiHost AI once a day (questions guests keep asking that the home's
 * information doesn't answer). Each can be put off for a week or dismissed, and acting on one earns points.
 */

export type Suggestion = {
  key: string; kind: "money" | "gap" | "quiet" | "guests" | "setup" | "ai" | "reviews";
  title: string; detail: string; value?: string; href: string; action: string; rank: number; ai?: boolean;
};
export const SUGGEST_POINTS = 15;

const SCHEMA = `
create table if not exists home_suggest_state (
  account_id uuid not null references accounts(id) on delete cascade,
  key text not null,
  hidden_until timestamptz,          -- "Not now": back after this
  dismissed boolean not null default false,
  primary key (account_id, key)
);
create table if not exists home_suggest_seen (
  account_id uuid not null references accounts(id) on delete cascade,
  key text not null,
  seen_at timestamptz not null default now(),
  primary key (account_id, key)
);
create table if not exists home_insights (
  account_id uuid primary key references accounts(id) on delete cascade,
  day date not null,
  items jsonb not null default '[]',
  status text not null default 'ready',   -- working | ready
  updated_at timestamptz not null default now()
);
`;
let ready: Promise<unknown> | null = null;
async function sdb() {
  const s = await db();
  ready ??= s.unsafe(SCHEMA).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}
const safe = async <T,>(f: () => Promise<T>, fallback: T): Promise<T> => { try { return await f(); } catch (e) { console.error("suggestion check failed", e); return fallback; } };
const gbp = (n: number) => `£${Math.round(n).toLocaleString("en-GB")}`;
const short = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const nightsBetween = (a: string, b: string) => Math.round((+new Date(b + "T12:00:00Z") - +new Date(a + "T12:00:00Z")) / 86400_000);

export async function suggestions(me: Staff, today: string): Promise<{ items: Suggestion[]; resolved: number }> {
  const props = (await accountProperties(me.account_id)).filter((p) => p.active);
  const ids = props.map((p) => p.id);
  const name = new Map(props.map((p) => [p.id, p.name]));
  const out: Suggestion[] = [];

  // Money: bills due in the next 5 days and not paid; the bank connection about to lapse.
  if (me.is_admin) {
    const month = today.slice(0, 7) + "-01";
    const nextMonth = addDays(addDays(month, 32).slice(0, 7) + "-01", 0);
    const bills = await safe(async () => [...(await monthBills(me.account_id, month)).bills, ...(today.slice(8) >= "26" ? (await monthBills(me.account_id, nextMonth)).bills : [])], []);
    const soon = bills.filter((b) => b.status === "unpaid" && !b.overdue && b.due_on >= today && b.due_on <= addDays(today, 5)).sort((a, b) => a.due_on.localeCompare(b.due_on));
    for (const b of soon.slice(0, 3)) {
      const days = nightsBetween(today, b.due_on);
      out.push({ key: `bill:${b.id}:${b.due_on}`, kind: "money", rank: 90 - days,
        title: `${b.service} for ${b.place} is due ${days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`}`,
        detail: `${b.supplier || b.service}${b.amount != null ? `, about ${gbp(b.amount)}` : ""}. It isn't marked paid yet.`,
        value: b.amount != null ? gbp(b.amount) : undefined, href: `/bills?b=${b.id}`, action: "Open bill" });
    }
    const banks = await safe(() => connections(me.account_id), []);
    for (const c of banks) {
      const left = c.valid_until ? Math.ceil((+new Date(c.valid_until) - Date.now()) / 86400_000) : null;
      if (c.status === "expired" || (left !== null && left <= 7)) out.push({ key: `bank:${c.id}`, kind: "money", rank: 85,
        title: c.status === "expired" ? `Reconnect ${c.bank}` : `${c.bank} needs reconnecting in ${left} day${left === 1 ? "" : "s"}`,
        detail: "Banks ask you to confirm access every 90 days. Until you do, bills won't turn green by themselves.", href: "/bills", action: "Reconnect" });
    }
  }

  // Calendar: worked out per real home. Duplicate listings grouped in Best Bookings count as one home, and bookings
  // the Best Bookings plan passes on don't count as staying. Blocked dates (the host's, or closed by a booking on a
  // twin listing) count as taken.
  if (ids.length) await safe(async () => {
    const { plans: homes } = await plans(me.account_id);
    const pass = new Set(homes.flatMap((h) => h.stays.filter((x) => x.decision === "pass").map((x) => x.id)));
    const inGroup = new Set(homes.flatMap((h) => h.listings.map((l) => l.id)));
    type Unit = { key: string; name: string; ids: Set<string>; href: string };
    const units: Unit[] = [
      ...homes.map((h) => ({ key: h.id, name: h.name, ids: new Set(h.listings.map((l) => l.id).filter((x) => ids.includes(x))), href: `/best-bookings?home=${h.id}` })),
      ...props.filter((p) => !inGroup.has(p.id)).map((p) => ({ key: p.id, name: p.name, ids: new Set([p.id]), href: `/staff/properties/${p.id}` })),
    ].filter((u) => u.ids.size);

    // Best Bookings: overlapping bookings to pass on.
    for (const h of homes) {
      const toPass = h.stays.filter((x) => x.decision === "pass" && x.check_in > today).sort((a, b) => a.check_in.localeCompare(b.check_in));
      if (!toPass.length) continue;
      const soon = nightsBetween(today, toPass[0].check_in);
      out.push({ key: `bb:${h.id}:${toPass.map((x) => x.id).join(",").slice(0, 120)}`, kind: "money", rank: 88 - Math.min(10, soon / 3),
        title: `Pass on ${toPass.length} overlapping booking${toPass.length === 1 ? "" : "s"} at ${h.name}`,
        detail: `${toPass[0].guest} (${short(toPass[0].check_in)}, ${toPass[0].listing}) ${toPass.length > 1 ? `and ${toPass.length - 1} more overlap` : "overlaps"} stays that earn more. Pass ${toPass.length === 1 ? "it" : "them"} to another host, then cancel on the booking site.`,
        value: h.pass.total ? gbp(h.pass.total) : undefined, href: `/best-bookings?home=${h.id}`, action: "Open Best Bookings" });
    }

    const t = await channelDb(me.account_id);
    const rows = await t<{ id: string; property_id: string; check_in: string; check_out: string; kind: string; total: string | null }[]>`
      select id::text, property_id::text, to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out, kind, total from bookings
      where property_id = any(${ids}) and kind in ('booking', 'blocked') and check_out > ${addDays(today, -180)} and check_in < ${addDays(today, 40)}`;
    const HORIZON = 30;
    const free: { u: Unit; runs: { from: string; to: string; n: number }[]; nights: number; perNight: number | null; firstIn: number }[] = [];
    for (const u of units) {
      const mine = rows.filter((r) => u.ids.has(r.property_id) && !pass.has(r.id));
      // Only homes that are taking guests: a stay in the last 4 months or one coming up.
      if (!mine.some((r) => r.kind === "booking" && r.check_out > addDays(today, -120))) continue;
      const paid = mine.filter((r) => r.kind === "booking" && r.total && Number(r.total) > 0);
      const pn = paid.reduce((n, r) => n + nightsBetween(r.check_in, r.check_out), 0);
      const perNight = pn ? paid.reduce((n, r) => n + Number(r.total), 0) / pn : null;
      const taken = (d: string) => mine.some((r) => r.check_in <= d && r.check_out > d);
      const guestOn = (d: string) => mine.some((r) => r.kind === "booking" && r.check_in <= d && r.check_out > d);
      const runs: { from: string; to: string; n: number }[] = [];
      for (let k = 0; k < HORIZON; k++) {
        const d = addDays(today, k);
        if (taken(d)) continue;
        const last = runs[runs.length - 1];
        if (last && last.to === d) { last.to = addDays(d, 1); last.n++; } else runs.push({ from: d, to: addDays(d, 1), n: 1 });
      }
      // Short gaps squeezed between two guests' stays: often shorter than the minimum stay, so they never sell by
      // themselves. Not next to dates the host blocked (a cleaning buffer or owner stay is on purpose).
      for (const r of runs) {
        if (r.n > 3 || r.from === today || r.to === addDays(today, HORIZON) || !guestOn(addDays(r.from, -1)) || !guestOn(r.to)) continue;
        out.push({ key: `gap:${u.key}:${r.from}`, kind: "gap", rank: 72 + (perNight ? Math.min(12, (perNight * r.n) / 60) : 0),
          title: `${r.n} empty night${r.n === 1 ? "" : "s"} between stays at ${u.name} (${short(r.from)} to ${short(r.to)})`,
          detail: `Squeezed between two stays, ${r.n === 1 ? "it's" : "they're"} probably shorter than your minimum stay. Allow a shorter stay or lower the price for ${r.n === 1 ? "that night" : "those nights"}.`,
          value: perNight ? `≈ ${gbp(perNight * r.n)}` : undefined, href: u.href, action: "Open calendar" });
        r.n = 0; // counted as a gap, not again below
      }
      const open = runs.filter((r) => r.n > 0);
      const nights = open.reduce((n, r) => n + r.n, 0);
      if (nights >= 3) free.push({ u, runs: open, nights, perNight, firstIn: nightsBetween(today, open[0].from) });
    }
    // Dates still free in the next 30 days, soonest and most valuable first; one suggestion each for the top homes.
    free.sort((a, b) => (a.firstIn - b.firstIn) || ((b.perNight ?? 0) * b.nights - (a.perNight ?? 0) * a.nights));
    const range = (r: { from: string; to: string; n: number }) => r.n === 1 ? short(r.from) : `${short(r.from)} to ${short(r.to)}`;
    for (const f of free.slice(0, free.length > 3 ? 2 : 3)) out.push({ key: `free:${f.u.key}:${today}`, kind: "quiet", rank: 64 - Math.min(10, f.firstIn),
      title: `${f.u.name} has ${f.nights} free night${f.nights === 1 ? "" : "s"} in the next 30 days`,
      detail: `Free: ${f.runs.slice(0, 2).map(range).join(", ")}${f.runs.length > 2 ? ` and ${f.runs.length - 2} more` : ""}. A short-notice price or a shorter minimum stay usually fills them.`,
      value: f.perNight ? `up to ${gbp(f.perNight * f.nights)}` : undefined, href: f.u.href, action: "See dates" });
    if (free.length > 3) {
      const rest = free.slice(2);
      out.push({ key: `free:more:${today}`, kind: "quiet", rank: 52,
        title: `${rest.length} more homes have free dates in the next 30 days`,
        detail: `${rest.slice(0, 3).map((f) => `${f.u.name} (${f.nights} nights)`).join(", ")}${rest.length > 3 ? ` and ${rest.length - 3} more` : ""}. Dynamic Pricing can lower prices for short-notice dates for you.`,
        href: "/dynamic-pricing", action: "Adjust prices" });
    }
  }, undefined);

  // Guests: tomorrow's arrivals without the check-in message switched on; reviews waiting for a reply.
  const account = await getAccount(me.account_id);
  if (inboxEnabled(account)) {
    await safe(async () => {
      const t = await channelDb(me.account_id);
      const [{ n }] = await t<{ n: number }[]>`select count(*)::int as n from bookings where kind = 'booking' and property_id = any(${ids}) and check_in = ${addDays(today, 1)}`;
      const s = await sdb();
      const [a] = await s<{ checkin_msg: boolean }[]>`select checkin_msg from accounts where id = ${me.account_id}`;
      if (n > 0 && !a?.checkin_msg) out.push({ key: `checkin:${today}`, kind: "guests", rank: 65,
        title: `${n} guest${n === 1 ? "" : "s"} arrive${n === 1 ? "s" : ""} tomorrow without the check-in message`,
        detail: "Switch on the automatic check-in message so they get the link to report a problem on arrival day.", href: "/inbox", action: "Switch it on" });
    }, undefined);
    const toReply = await safe(() => reviewsToDo(me.account_id), 0);
    if (toReply > 0) out.push({ key: `reviews:${today}`, kind: "reviews", rank: 55,
      title: `${toReply} review${toReply === 1 ? " is" : "s are"} waiting for your reply`,
      detail: "Guests read replies when they choose where to stay, and a reply shows you care.", href: "/reviews", action: "Reply" });
  }

  // Setup gaps that make AI replies weaker.
  await safe(async () => {
    const noPlace: string[] = [], noWifi: string[] = [], noTimes: string[] = [];
    for (const p of props.slice(0, 80)) {
      const d = await rawProfile(p.id).catch(() => null) as Record<string, Record<string, unknown>> | null;
      const arr = d?.arrival ?? {};
      if (!(await homeLocation(p.id).catch(() => true))) noPlace.push(p.name);
      if (!arr.wifi_name) noWifi.push(p.name);
      if (!arr.checkin_from) noTimes.push(p.name);
    }
    const list = (xs: string[]) => xs.length <= 2 ? xs.join(" and ") : `${xs.slice(0, 2).join(", ")} and ${xs.length - 2} more`;
    if (noPlace.length) out.push({ key: `setup:place`, kind: "setup", rank: 45, title: `Add an address to ${list(noPlace)}`,
      detail: "Without it, AI replies can't suggest nearby restaurants, shops or transport.", href: "/staff/properties", action: "Add address" });
    if (noWifi.length) out.push({ key: `setup:wifi`, kind: "setup", rank: 40, title: `Add Wi-Fi details for ${list(noWifi)}`,
      detail: "It's the most asked question after check-in. Once it's in the Knowledge hub, AI replies answer it for you.", href: "/staff/properties", action: "Add Wi-Fi" });
    if (noTimes.length) out.push({ key: `setup:times`, kind: "setup", rank: 38, title: `Set check-in times for ${list(noTimes)}`,
      detail: "AI replies and the check-in message need them, or they leave a gap for you to fill.", href: "/staff/properties", action: "Set times" });
  }, undefined);

  // From TrustiHost AI: questions guests keep asking (worked out once a day, in the background).
  const insight = await safe(() => latestInsight(me.account_id, today, ids, name), []);
  out.push(...insight);

  // Hidden for now or dismissed.
  const s = await sdb();
  const state = await s<{ key: string; hidden_until: Date | null; dismissed: boolean }[]>`select key, hidden_until, dismissed from home_suggest_state where account_id = ${me.account_id}`;
  const off = new Set(state.filter((x) => x.dismissed || (x.hidden_until && +x.hidden_until > Date.now())).map((x) => x.key));
  const shown = out.filter((x) => !off.has(x.key)).sort((a, b) => b.rank - a.rank);
  const resolved = await award(me.account_id, today, shown.map((x) => x.key), new Set(state.map((x) => x.key)));
  return { items: shown, resolved };
}

/**
 * Points for suggestions the host dealt with: one that was showing and has now gone by itself (not put off or
 * dismissed) earns SUGGEST_POINTS once. The AI one is only counted on the day it was made.
 */
async function award(accountId: string, today: string, now: string[], parked: Set<string>) {
  const s = await sdb();
  const before = await s<{ key: string }[]>`select key from home_suggest_seen where account_id = ${accountId}`;
  const live = new Set(now);
  const gone = before.map((x) => x.key).filter((k) => !live.has(k) && !parked.has(k));
  // Only count ones that went because something was done, not because the day moved on.
  const earned = gone.filter((k) => /^(bill|bank|setup|bb):/.test(k) || k.endsWith(":" + today) || (k.startsWith("gap:") && k.slice(-10) > today));
  for (const k of earned) await s`insert into home_points (account_id, day, key, points) values (${accountId}, ${today}, ${"tip:" + k}, ${SUGGEST_POINTS}) on conflict do nothing`;
  if (gone.length) await s`delete from home_suggest_seen where account_id = ${accountId} and key = any(${gone})`;
  if (now.length) await s`insert into home_suggest_seen ${s(now.map((key) => ({ account_id: accountId, key })))} on conflict do nothing`;
  return earned.length;
}

/** The latest AI insight. Starts today's in the background if there isn't one yet; shows yesterday's meanwhile. */
async function latestInsight(accountId: string, today: string, ids: string[], name: Map<string, string>): Promise<Suggestion[]> {
  const s = await sdb();
  const [row] = await s<{ day: string; items: { home: string; topic: string; times: number; add: string }[]; status: string; updated_at: Date }[]>`
    select to_char(day, 'YYYY-MM-DD') as day, items, status, updated_at from home_insights where account_id = ${accountId}`;
  const stale = !row || (row.day < today && !(row.status === "working" && Date.now() - +row.updated_at < 10 * 60_000));
  if (stale && aiConfigured() && ids.length) {
    const [claim] = await s`insert into home_insights (account_id, day, status) values (${accountId}, ${today}, 'working')
      on conflict (account_id) do update set status = 'working', updated_at = now()
      where home_insights.day < ${today} and (home_insights.status <> 'working' or home_insights.updated_at < now() - interval '10 minutes') returning 1`;
    if (claim) after(() => buildInsight(accountId, today, ids, name).catch((e) => console.error("home insight failed", e)));
  }
  return (row?.items ?? []).filter((i) => name.has(i.home)).map((i) => ({
    key: `ai:${i.home}:${i.topic.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}`, kind: "ai", ai: true, rank: 75 + Math.min(10, i.times),
    title: `Guests asked about "${i.topic}" ${i.times} times at ${name.get(i.home)}`,
    detail: `${i.add} Add it once to the Knowledge hub and AI replies will answer it from now on.`, href: `/staff/properties/${i.home}`, action: "Add the answer",
  }));
}

async function buildInsight(accountId: string, today: string, ids: string[], name: Map<string, string>) {
  const s = await sdb();
  let items: { home: string; topic: string; times: number; add: string }[] = [];
  try {
    const t = await inboxDb(accountId);
    const msgs = await t<{ property_id: string; text: string }[]>`
      select x.property_id::text, left(coalesce(m.body_en, m.body), 280) as text from inbox_messages m join inbox_threads x on x.id = m.thread_id
      where m.incoming and m.body <> '' and m.sent_at > now() - interval '30 days' and x.property_id = any(${ids})
      order by m.sent_at desc limit 400`;
    // Only homes with enough guest messages to show a pattern; the busiest first.
    const by = new Map<string, string[]>();
    for (const m of msgs) by.set(m.property_id, [...(by.get(m.property_id) ?? []), m.text.replace(/\s+/g, " ").trim()]);
    const homes = [...by.entries()].filter(([, q]) => q.length >= 3).sort((a, b) => b[1].length - a[1].length).slice(0, 8);
    if (homes.length) {
      const refs = homes.map(([id], i) => ({ id, ref: `H${i + 1}` }));
      const res = await repeatQuestions(await Promise.all(homes.map(async ([id, q], i) => ({
        ref: refs[i].ref, name: name.get(id) ?? "Home", info: (await replyKnowledge(id, true).catch(() => "")).slice(0, 4000), questions: q.slice(0, 60) }))));
      items = (res ?? []).map((r) => ({ ...r, home: refs.find((x) => x.ref === r.home)?.id ?? "" })).filter((r) => r.home);
    }
  } finally {
    await s`update home_insights set day = ${today}, items = ${s.json(items)}, status = 'ready', updated_at = now() where account_id = ${accountId}`;
  }
}

/** "Not now" (back in a week) or "Dismiss" (gone for good). */
export async function setSuggestion(accountId: string, key: string, how: "later" | "dismiss") {
  const s = await sdb();
  await s`delete from home_suggest_seen where account_id = ${accountId} and key = ${key}`;
  await s`insert into home_suggest_state (account_id, key, hidden_until, dismissed) values (${accountId}, ${key}, ${how === "later" ? s`now() + interval '7 days'` : null}, ${how === "dismiss"})
    on conflict (account_id, key) do update set hidden_until = excluded.hidden_until, dismissed = excluded.dismissed`;
}
