import { db } from "./db";
import { accountProperties, channelDb, dedupe } from "./channels";
import { cleaningDb } from "./cleaning";
import { inboxDb, inboxEnabled } from "./inbox";
import { overdueCount } from "./bills";
import { getAccount } from "./billing";
import type { Staff } from "./auth";

/**
 * Home: the page hosts land on after signing in. Today's (or this week's) stays at a glance, one to-do list made of the
 * jobs TrustiHost spots (replies, cleaners to assign, bills overdue...) plus the host's own, and a light game on top:
 * points for every job cleared, a daily score, a streak of clear days and a level.
 */

export const POINTS = { todo: 10, auto: 20, clear: 50 } as const;
export const LEVELS = [
  { name: "New host", min: 0 }, { name: "Rising host", min: 200 }, { name: "Pro host", min: 600 },
  { name: "Star host", min: 1500 }, { name: "Super host", min: 3500 }, { name: "Legend", min: 7000 },
];
export function level(points: number) {
  let i = 0;
  LEVELS.forEach((l, n) => { if (points >= l.min) i = n; });
  const next = LEVELS[i + 1];
  return { name: LEVELS[i].name, index: i, next: next ? { name: next.name, toGo: next.min - points } : null,
    progress: next ? (points - LEVELS[i].min) / (next.min - LEVELS[i].min) : 1 };
}

const SCHEMA = `
create table if not exists home_todos (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts(id) on delete cascade,
  title text not null,
  due date,
  done_at timestamptz,
  done_by text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists home_todos_account_idx on home_todos(account_id, done_at);
-- Points: one row per thing done, so nothing counts twice.
create table if not exists home_points (
  account_id uuid not null references accounts(id) on delete cascade,
  day date not null,
  key text not null,
  points int not null,
  created_at timestamptz not null default now(),
  primary key (account_id, day, key)
);
-- The jobs TrustiHost spotted each day (largest count seen), so a job that's gone counts as done, not as never there.
create table if not exists home_days (
  account_id uuid not null references accounts(id) on delete cascade,
  day date not null,
  seen jsonb not null default '{}',
  cleared boolean not null default false,
  primary key (account_id, day)
);
`;
let ready: Promise<unknown> | null = null;
async function hdb() {
  const s = await db();
  ready ??= s.unsafe(SCHEMA).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}

export function londonDay(now = new Date()) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const g = (t: string) => p.find((x) => x.type === t)!.value;
  return `${g("year")}-${g("month")}-${g("day")}`;
}
export const addDays = (d: string, n: number) => new Date(+new Date(d + "T12:00:00Z") + n * 86400_000).toISOString().slice(0, 10);

export type Stay = { id: string; property: string; property_id: string; guest: string; guests: number | null; channel: string; check_in: string; check_out: string };
export type AutoTask = { key: string; title: string; n: number; href: string; done: boolean; points: number };
export type Todo = { id: string; title: string; due: string | null; done: boolean; done_by: string; overdue: boolean };

const safe = async <T,>(f: () => Promise<T>, fallback: T): Promise<T> => { try { return await f(); } catch { return fallback; } };

export async function homeData(me: Staff, date: string, span: "day" | "week") {
  const today = londonDay();
  const from = date, to = addDays(date, span === "week" ? 7 : 1); // [from, to)
  const props = (await accountProperties(me.account_id)).filter((p) => p.active);
  const name = new Map(props.map((p) => [p.id, p.name]));
  const ids = props.map((p) => p.id);
  const t = await channelDb(me.account_id);

  // Stays touching the range (booked guests only, not blocked dates), each seen once even if two sites sent it.
  const rows = ids.length ? await t<{ id: string; property_id: string; channel: string; source: string; check_in: string; check_out: string; guest_name: string | null; guests: number | null }[]>`
    select id::text, property_id::text, channel, source, to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out, guest_name, guests
    from bookings where kind = 'booking' and property_id = any(${ids}) and check_in <= ${to} and check_out >= ${from}` : [];
  const stays: Stay[] = dedupe(rows).map((r) => ({ id: r.id, property: name.get(r.property_id) ?? "A listing", property_id: r.property_id, guest: r.guest_name || "Guest",
    guests: r.guests, channel: r.channel, check_in: r.check_in, check_out: r.check_out }));
  const inRange = (d: string) => d >= from && d < to;
  const arrivals = stays.filter((s) => inRange(s.check_in)).sort((a, b) => a.check_in.localeCompare(b.check_in) || a.property.localeCompare(b.property));
  const departures = stays.filter((s) => inRange(s.check_out)).sort((a, b) => a.check_out.localeCompare(b.check_out) || a.property.localeCompare(b.property));
  // Staying: in the home during the range without arriving or leaving in it (for a day: mid-stay that night).
  const staying = stays.filter((s) => s.check_in < from && s.check_out > addDays(to, -1)).sort((a, b) => a.check_out.localeCompare(b.check_out));
  const turnovers = departures.filter((d) => arrivals.some((a) => a.property_id === d.property_id && a.check_in === d.check_out))
    .map((d) => ({ ...d, next: arrivals.find((a) => a.property_id === d.property_id && a.check_in === d.check_out)! }));
  // How full: nights booked out of nights available in the range.
  const nights = span === "week" ? 7 : 1;
  let booked = 0;
  for (const s of stays) for (let i = 0; i < nights; i++) { const n = addDays(from, i); if (s.check_in <= n && s.check_out > n) booked++; }
  const occupancy = ids.length ? Math.round((booked / (ids.length * nights)) * 100) : 0;

  // Cleans in the range, and those in the next week with no cleaner.
  const cleans = await safe(async () => {
    const c = await cleaningDb(me.account_id);
    const [r] = await c<{ n: number; unassigned: number; soon_unassigned: number }[]>`
      select count(*) filter (where scheduled_date >= ${from} and scheduled_date < ${to})::int as n,
        count(*) filter (where scheduled_date >= ${from} and scheduled_date < ${to} and cleaner_id is null)::int as unassigned,
        count(*) filter (where scheduled_date >= ${today} and scheduled_date < ${addDays(today, 7)} and cleaner_id is null)::int as soon_unassigned
      from cleans where status <> 'cancelled' and property_id = any(${ids})`;
    return r;
  }, { n: 0, unassigned: 0, soon_unassigned: 0 });

  const account = await getAccount(me.account_id);
  const inbox = inboxEnabled(account) ? await safe(async () => {
    const i = await inboxDb(me.account_id);
    const [r] = await i<{ enquiries: number; requests: number; replies: number; drafts: number }[]>`
      select count(*) filter (where reservation_status in ('inquiry', 'preapproved', 'offered') and last_incoming)::int as enquiries,
        count(*) filter (where reservation_status = 'request')::int as requests,
        count(*) filter (where last_incoming and last_message_at > now() - interval '7 days')::int as replies,
        (select count(*)::int from inbox_drafts d join inbox_threads x on x.id = d.thread_id where d.status = 'ready' and not x.archived) as drafts
      from inbox_threads where not archived`;
    return r;
  }, null) : null;

  const s = await hdb();
  const [maint] = ids.length ? await s<{ open: number; urgent: number }[]>`
    select count(*)::int as open, count(*) filter (where severity in ('urgent', 'emergency'))::int as urgent
    from issues where property_id = any(${ids}) and status not in ('fixed', 'resolved')` : [{ open: 0, urgent: 0 }];
  const bills = me.is_admin ? await safe(() => overdueCount(me.account_id), 0) : 0;

  // The jobs TrustiHost spotted. Counted for today, whatever day is on screen.
  const found: Omit<AutoTask, "done" | "points">[] = [
    inbox && inbox.requests ? { key: "requests", title: `Answer ${inbox.requests} booking request${inbox.requests === 1 ? "" : "s"}`, n: inbox.requests, href: "/inbox" } : null,
    inbox && inbox.drafts ? { key: "drafts", title: `Approve ${inbox.drafts} AI repl${inbox.drafts === 1 ? "y" : "ies"}`, n: inbox.drafts, href: "/inbox?f=drafts" } : null,
    inbox && inbox.replies ? { key: "replies", title: `Reply to ${inbox.replies} guest${inbox.replies === 1 ? "" : "s"}`, n: inbox.replies, href: "/inbox" } : null,
    cleans.soon_unassigned ? { key: "cleaners", title: `Give ${cleans.soon_unassigned} clean${cleans.soon_unassigned === 1 ? "" : "s"} a cleaner`, n: cleans.soon_unassigned, href: "/cleaning" } : null,
    maint?.urgent ? { key: "urgent", title: `Sort ${maint.urgent} urgent repair${maint.urgent === 1 ? "" : "s"}`, n: maint.urgent, href: "/staff" } : null,
    bills ? { key: "bills", title: `Check ${bills} bill${bills === 1 ? "" : "s"} overdue`, n: bills, href: "/bills" } : null,
  ].filter(Boolean) as Omit<AutoTask, "done" | "points">[];
  const auto = await trackAuto(me.account_id, today, found);

  const todos = await s<{ id: string; title: string; due: string | null; done_at: Date | null; done_by: string }[]>`
    select id::text, title, to_char(due, 'YYYY-MM-DD') as due, done_at, done_by from home_todos
    where account_id = ${me.account_id} and (done_at is null or done_at > now() - interval '20 hours')
    order by done_at nulls first, due nulls last, created_at limit 60`;
  const todoList: Todo[] = todos.map((x) => ({ id: x.id, title: x.title, due: x.due, done: !!x.done_at, done_by: x.done_by, overdue: !x.done_at && !!x.due && x.due < today }));

  const game = await gameState(me.account_id, today, auto, todoList);
  return {
    date, span, today, from, to: addDays(to, -1),
    counts: { staying: staying.length, arrivals: arrivals.length, departures: departures.length, turnovers: turnovers.length, cleans: cleans.n, unassigned: cleans.unassigned,
      enquiries: inbox?.enquiries ?? null, requests: inbox?.requests ?? null, repairs: maint?.open ?? 0, occupancy, homes: ids.length },
    arrivals, departures, staying, turnovers, auto, todos: todoList, game,
  };
}

/**
 * Remembers each job's largest count today. A job seen earlier and now at 0 shows ticked, and earns its points once.
 */
async function trackAuto(accountId: string, today: string, found: Omit<AutoTask, "done" | "points">[]): Promise<AutoTask[]> {
  const s = await hdb();
  const [row] = await s<{ seen: Record<string, { n: number; title: string; href: string }> }[]>`
    insert into home_days (account_id, day) values (${accountId}, ${today}) on conflict (account_id, day) do update set day = excluded.day returning seen`;
  const seen = { ...(row?.seen ?? {}) };
  const out: AutoTask[] = [];
  for (const f of found) {
    seen[f.key] = { n: Math.max(seen[f.key]?.n ?? 0, f.n), title: f.title, href: f.href };
    out.push({ ...f, done: false, points: POINTS.auto });
  }
  for (const [key, v] of Object.entries(seen)) {
    if (found.some((f) => f.key === key)) continue;
    // Gone since it was spotted: done.
    out.push({ key, title: doneTitle(key, v.n), n: v.n, href: v.href, done: true, points: POINTS.auto });
    await s`insert into home_points (account_id, day, key, points) values (${accountId}, ${today}, ${"auto:" + key}, ${POINTS.auto}) on conflict do nothing`;
  }
  await s`update home_days set seen = ${s.json(seen)} where account_id = ${accountId} and day = ${today}`;
  return out;
}
function doneTitle(key: string, n: number) {
  const pl = (w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  return ({ requests: `Answered ${pl("booking request")}`, drafts: `Approved the AI replies`, replies: `Replied to ${pl("guest")}`, cleaners: `Gave ${pl("clean")} a cleaner`,
    urgent: `Sorted ${pl("urgent repair")}`, bills: `Checked ${pl("overdue bill")}` } as Record<string, string>)[key] ?? "Done";
}

async function gameState(accountId: string, today: string, auto: AutoTask[], todos: Todo[]) {
  const s = await hdb();
  const dueToday = todos.filter((x) => !x.due || x.due <= today);
  const total = auto.length + dueToday.length;
  const done = auto.filter((a) => a.done).length + dueToday.filter((x) => x.done).length;
  // Clear day: everything on today's list done (and there was something to do).
  if (total > 0 && done === total) {
    await s`update home_days set cleared = true where account_id = ${accountId} and day = ${today}`;
    await s`insert into home_points (account_id, day, key, points) values (${accountId}, ${today}, 'clear', ${POINTS.clear}) on conflict do nothing`;
  }
  const [p] = await s<{ total: number; today: number }[]>`
    select coalesce(sum(points), 0)::int as total, coalesce(sum(points) filter (where day = ${today}), 0)::int as today from home_points where account_id = ${accountId}`;
  // Streak: clear days in a row, up to today (today counts once it's clear; until then the streak from yesterday stands).
  const days = await s<{ day: string; cleared: boolean }[]>`
    select to_char(day, 'YYYY-MM-DD') as day, cleared from home_days where account_id = ${accountId} and day > ${addDays(today, -400)} order by day desc`;
  const cleared = new Set(days.filter((d) => d.cleared).map((d) => d.day));
  let streak = 0;
  for (let d = cleared.has(today) ? today : addDays(today, -1); cleared.has(d); d = addDays(d, -1)) streak++;
  const week = Array.from({ length: 7 }, (_, i) => { const d = addDays(today, i - 6); return { day: d, cleared: cleared.has(d) }; });
  return { total, done, score: total ? Math.round((done / total) * 100) : 100, points: p.total, today: p.today, streak, week, level: level(p.total) };
}

/* ---------- the host's own to-dos ---------- */

export async function addTodo(me: Staff, title: string, due: string | null) {
  const s = await hdb();
  const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from home_todos where account_id = ${me.account_id} and done_at is null`;
  if (n >= 200) throw new Error("You have 200 to-dos open. Tick some off first.");
  const [r] = await s<{ id: string }[]>`insert into home_todos (account_id, title, due, created_by) values (${me.account_id}, ${title}, ${due}, ${me.name}) returning id::text`;
  return r.id;
}
export async function tickTodo(me: Staff, id: string, done: boolean) {
  const s = await hdb();
  const today = londonDay();
  const [r] = done
    ? await s<{ id: string }[]>`update home_todos set done_at = now(), done_by = ${me.name} where id = ${id} and account_id = ${me.account_id} returning id::text`
    : await s<{ id: string }[]>`update home_todos set done_at = null, done_by = '' where id = ${id} and account_id = ${me.account_id} returning id::text`;
  if (!r) return false;
  // Points once per to-do, and taken back if it's unticked the same day.
  if (done) await s`insert into home_points (account_id, day, key, points) values (${me.account_id}, ${today}, ${"todo:" + id}, ${POINTS.todo}) on conflict do nothing`;
  else await s`delete from home_points where account_id = ${me.account_id} and day = ${today} and key = ${"todo:" + id}`;
  return true;
}
export async function deleteTodo(me: Staff, id: string) {
  const s = await hdb();
  await s`delete from home_todos where id = ${id} and account_id = ${me.account_id}`;
}
