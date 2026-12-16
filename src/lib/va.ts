import type { Sql } from "postgres";
import { db } from "./db";
import { tenantDb } from "./tenant";
import { channelDb } from "./channels";
import { inboxDb } from "./inbox";
import { HttpError } from "./errors";
import { planIncludes } from "./plans";

/**
 * VA Desk: a ticket system for virtual assistants.
 * Tickets come from three places:
 *  - message: a guest is waiting for a reply in the inbox (opened and closed automatically, with a reply timer)
 *  - dates:   a listing has empty nights coming up that need filling (prices, minimum stays, promotions)
 *  - task / todo: anything the host writes by hand, with a checklist
 */
const SCHEMA = `
create table if not exists va_tickets (
  id uuid primary key default gen_random_uuid(),
  ref bigserial,
  account_id uuid not null,
  kind text not null,                    -- message | dates | task | todo
  source text,                           -- msg:<thread> or dates:<property>:<week>; null for tickets made by hand
  title text not null,
  body text not null default '',
  status text not null default 'open',   -- open | progress | waiting | done
  priority text not null default 'normal', -- low | normal | high | urgent
  assignee uuid,
  created_by uuid,
  property_id uuid,
  thread_id uuid,
  due_at timestamptz,
  waiting_since timestamptz,
  done_at timestamptz,
  done_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists va_tickets_source_idx on va_tickets(account_id, source) where source is not null;
create index if not exists va_tickets_account_idx on va_tickets(account_id, status, updated_at desc);
create table if not exists va_items (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references va_tickets(id) on delete cascade,
  text text not null,
  done boolean not null default false,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists va_items_ticket_idx on va_items(ticket_id, position);
create table if not exists va_notes (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references va_tickets(id) on delete cascade,
  tech_id uuid,
  who text not null default '',
  body text not null,
  system boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists va_notes_ticket_idx on va_notes(ticket_id, created_at);
`;
const ready = new WeakMap<object, Promise<void>>();

export async function vaDb(accountId: string): Promise<Sql> {
  const t = await tenantDb(accountId);
  if (!ready.has(t)) ready.set(t, t.unsafe(SCHEMA).then(() => undefined).catch((e) => { ready.delete(t); throw e; }));
  await ready.get(t);
  return t;
}

/** Minutes a guest should wait at most for a reply before the ticket is overdue. */
export const REPLY_MINUTES = 60;
export const KINDS = ["message", "dates", "task", "todo"] as const;
export const STATUSES = ["open", "progress", "waiting", "done"] as const;
export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;

export async function requireVa(accountId: string) {
  const s = await db();
  const [a] = await s<{ is_owner: boolean; plan_tier: string | null }[]>`select is_owner, plan_tier from accounts where id = ${accountId}`;
  if (!a) throw new HttpError(404, "Account not found.");
  if (!a.is_owner && !planIncludes(a.plan_tier ?? "pro", "va")) throw new HttpError(403, "VA Desk is included in the Pro and Complete packages. Switch package in Billing to use it.");
}

export async function note(t: Sql, ticketId: string, body: string, who: { id: string | null; name: string } | null, system = false) {
  await t`insert into va_notes (ticket_id, tech_id, who, body, system) values (${ticketId}, ${who?.id ?? null}, ${who?.name ?? ""}, ${body.slice(0, 4000)}, ${system})`;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const nice = (s: string) => new Date(s + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
/** Monday of this week, so each listing gets at most one "fill these dates" ticket a week. */
const weekKey = () => { const d = new Date(); const day = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - day); return iso(d); };

const last = new Map<string, number>();

/** Opens, updates and closes the automatic tickets. Cheap enough to run on page load (at most once a minute per account) and from the cron. */
export async function syncVa(accountId: string, force = false) {
  if (!force && Date.now() - (last.get(accountId) ?? 0) < 60_000) return;
  last.set(accountId, Date.now());
  const t = await vaDb(accountId);
  await syncMessages(accountId, t).catch((e) => console.error("VA message tickets failed", e));
  await syncDates(accountId, t).catch((e) => console.error("VA date tickets failed", e));
}

async function syncMessages(accountId: string, t: Sql) {
  let ib: Sql;
  try { ib = await inboxDb(accountId); } catch { return; }
  const s = await db();
  const props = await s<{ id: string; name: string }[]>`select id, name from properties where account_id = ${accountId}`;
  const pname = new Map(props.map((p) => [p.id, p.name]));
  const pids = props.map((p) => p.id);
  // Guests waiting on a reply: the last message in the conversation is theirs, in the last 7 days.
  const waiting = pids.length ? await ib<{ id: string; guest_name: string | null; channel: string | null; property_id: string | null; last_message_at: Date; last_preview: string | null; check_in: string | null }[]>`
    select id, guest_name, channel, property_id, last_message_at, last_preview, to_char(check_in, 'YYYY-MM-DD') as check_in from inbox_threads
    where last_incoming and not archived and last_message_at > now() - interval '7 days'
      and (property_id is null or property_id = any(${pids}))` : [];
  const site: Record<string, string> = { airbnb: "Airbnb", booking: "Booking.com", vrbo: "Vrbo", expedia: "Expedia", direct: "Direct", whatsapp: "WhatsApp" };
  for (const w of waiting) {
    const src = `msg:${w.id}`;
    const where = w.property_id ? pname.get(w.property_id) ?? "" : "";
    const title = `Reply to ${w.guest_name || "a guest"}${where ? ` · ${where}` : ""}`;
    const body = `${site[w.channel ?? ""] ?? "Guest"} message: ${(w.last_preview ?? "").slice(0, 400)}`;
    const due = new Date(w.last_message_at.getTime() + REPLY_MINUTES * 60_000);
    // Arriving within 2 days, or already waiting over the limit: urgent.
    const soon = w.check_in && w.check_in <= addDays(iso(new Date()), 2);
    const prio = due.getTime() < Date.now() || soon ? "urgent" : "high";
    const [row] = await t<{ id: string; status: string; waiting_since: Date | null; done_at: Date | null }[]>`
      select id, status, waiting_since, done_at from va_tickets where account_id = ${accountId} and source = ${src}`;
    if (!row) {
      const [n] = await t<{ id: string }[]>`insert into va_tickets (account_id, kind, source, title, body, priority, property_id, thread_id, due_at, waiting_since)
        values (${accountId}, 'message', ${src}, ${title}, ${body}, ${prio}, ${w.property_id}, ${w.id}, ${due}, ${w.last_message_at})
        on conflict (account_id, source) where source is not null do nothing returning id`;
      if (n) await note(t, n.id, "Guest is waiting for a reply.", null, true);
    } else if (row.status === "done") {
      // A new message after the ticket was closed: open it again.
      if (!row.done_at || w.last_message_at > row.done_at) {
        await t`update va_tickets set status = 'open', title = ${title}, body = ${body}, priority = ${prio}, due_at = ${due}, waiting_since = ${w.last_message_at}, done_at = null, done_note = null, updated_at = now() where id = ${row.id}`;
        await note(t, row.id, "The guest sent a new message, so this is open again.", null, true);
      }
    } else if (!row.waiting_since || w.last_message_at.getTime() !== row.waiting_since.getTime()) {
      await t`update va_tickets set body = ${body}, title = ${title}, priority = ${prio}, waiting_since = coalesce(waiting_since, ${w.last_message_at}), due_at = coalesce(due_at, ${due}), updated_at = now() where id = ${row.id}`;
    }
  }
  // Conversations now answered: close their tickets.
  const open = await t<{ id: string; thread_id: string }[]>`select id, thread_id from va_tickets where account_id = ${accountId} and kind = 'message' and status <> 'done' and thread_id is not null`;
  if (!open.length) return;
  const still = new Set(waiting.map((w) => w.id));
  for (const o of open) {
    if (still.has(o.thread_id)) continue;
    const [th] = await ib<{ last_incoming: boolean | null; archived: boolean }[]>`select last_incoming, archived from inbox_threads where id = ${o.thread_id}`;
    const why = !th ? "Conversation removed." : th.archived ? "Conversation archived." : th.last_incoming ? "Older than 7 days." : "Answered.";
    await t`update va_tickets set status = 'done', done_at = now(), done_note = ${why}, updated_at = now() where id = ${o.id}`;
    await note(t, o.id, `Closed automatically: ${why}`, null, true);
  }
}

async function syncDates(accountId: string, t: Sql) {
  const s = await db();
  const props = await s<{ id: string; name: string }[]>`select id, name from properties where account_id = ${accountId} and active order by name`;
  if (!props.length) return;
  const ch = await channelDb(accountId);
  const today = iso(new Date());
  const end = addDays(today, 21);
  const rows = await ch<{ property_id: string; check_in: string; check_out: string }[]>`
    select property_id, to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out from bookings
    where property_id = any(${props.map((p) => p.id)}) and kind <> 'echo' and check_out > ${today} and check_in < ${end}`;
  const wk = weekKey();
  for (const p of props) {
    const mine = rows.filter((r) => r.property_id === p.id);
    const gaps: [string, string][] = [];
    for (let d = today; d < end; d = addDays(d, 1)) {
      if (mine.some((r) => r.check_in <= d && d < r.check_out)) continue;
      const g = gaps[gaps.length - 1];
      if (g && addDays(g[1], 1) === d) g[1] = d; else gaps.push([d, d]);
    }
    const nights = gaps.reduce((n, [a, b]) => n + Math.round((Date.parse(b) - Date.parse(a)) / 86400_000) + 1, 0);
    const src = `dates:${p.id}:${wk}`;
    const [row] = await t<{ id: string; status: string }[]>`select id, status from va_tickets where account_id = ${accountId} and source = ${src}`;
    if (!nights) {
      if (row && row.status !== "done") {
        await t`update va_tickets set status = 'done', done_at = now(), done_note = 'All nights booked.', updated_at = now() where id = ${row.id}`;
        await note(t, row.id, "Closed automatically: every night in the next 3 weeks is now booked.", null, true);
      }
      continue;
    }
    const list = gaps.map(([a, b]) => (a === b ? nice(a) : `${nice(a)} – ${nice(b)}`)).join("\n");
    const title = `Fill ${nights} empty night${nights === 1 ? "" : "s"} · ${p.name}`;
    const body = `Empty nights in the next 3 weeks:\n${list}\n\nIdeas: lower the price for these nights, shorten the minimum stay, allow same-day check-in, or run a promotion on the booking sites.`;
    const first = gaps[0][0];
    const daysAway = Math.round((Date.parse(first) - Date.parse(today)) / 86400_000);
    const prio = daysAway <= 2 ? "urgent" : daysAway <= 7 ? "high" : "normal";
    const due = new Date(first + "T12:00:00Z");
    if (!row) {
      const [n] = await t<{ id: string }[]>`insert into va_tickets (account_id, kind, source, title, body, priority, property_id, due_at)
        values (${accountId}, 'dates', ${src}, ${title}, ${body}, ${prio}, ${p.id}, ${due})
        on conflict (account_id, source) where source is not null do nothing returning id`;
      if (n) await note(t, n.id, "Empty nights found on the calendar.", null, true);
    } else if (row.status !== "done") {
      await t`update va_tickets set title = ${title}, body = ${body}, priority = ${prio}, due_at = ${due}, updated_at = now() where id = ${row.id}`;
    }
  }
  // Last week's date tickets nobody closed: close them (this week's ticket replaces them).
  await t`update va_tickets set status = 'done', done_at = now(), done_note = 'Replaced by this week''s ticket.', updated_at = now()
    where account_id = ${accountId} and kind = 'dates' and status <> 'done' and source not like ${"dates:%:" + wk}`;
}

/** People who can take VA tickets: the host's own logins (not cleaning- or maintenance-only). */
export async function team(accountId: string) {
  const s = await db();
  return s<{ id: string; name: string }[]>`select id, name from technicians where account_id = ${accountId} and active and not cleaning_only and not maintenance_only order by name`;
}
