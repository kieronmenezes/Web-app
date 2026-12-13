import { after } from "next/server";
import { db } from "./db";
import { cleaningDb } from "./cleaning";
import { getAccount } from "./billing";
import { hostsOf, send } from "./notifications";
import type { Staff } from "./auth";
import { bad } from "./http";
import { hostLogins } from "./crew-hosts";

/**
 * Messages between a host's team and each of their cleaners. Each cleaner has one conversation with the host team.
 * New messages reach the cleaner's phone through the app, or by text message if they don't have the app.
 */

const SCHEMA = `
create table if not exists crew_messages (
  id uuid primary key default gen_random_uuid(),
  cleaner_id uuid not null,
  sender_id uuid not null,
  from_cleaner boolean not null,
  body text not null default '',
  clean_id uuid,
  photo bytea,
  photo_type text,
  read_at timestamptz,
  texted boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists crew_messages_thread_idx on crew_messages(cleaner_id, created_at);
`;
type Sql = Awaited<ReturnType<typeof cleaningDb>>;
const ready = new WeakMap<object, Promise<void>>();
export async function crewDb(accountId: string): Promise<Sql> {
  const t = await cleaningDb(accountId);
  if (!ready.has(t)) ready.set(t, t.unsafe(SCHEMA).then(() => undefined).catch((e) => { ready.delete(t); throw e; }));
  await ready.get(t);
  return t;
}

/** People in this account who clean: Cleaning-Portal-only logins and team members marked as cleaners. */
export async function crewOf(accountId: string) {
  const s = await db();
  return s<{ id: string; name: string; phone: string; cleaning_only: boolean; is_admin: boolean }[]>`
    select id, name, phone, cleaning_only, is_admin from technicians where account_id = ${accountId} and active and (cleaning_only or is_cleaner) order by name`;
}

/** Admins see every conversation; anyone else who cleans sees only their own. */
export const isHostSide = (me: Staff) => me.is_admin && !me.cleaning_only;

export type CrewMessage = { id: string; cleaner_id: string; sender_id: string; sender: string; from_cleaner: boolean; body: string; clean_id: string | null; clean: string | null; photo: string | null; read_at: string | null; created_at: string };

export async function threadOf(accountId: string, cleanerId: string): Promise<CrewMessage[]> {
  const t = await crewDb(accountId);
  const rows = await t<{ id: string; cleaner_id: string; sender_id: string; from_cleaner: boolean; body: string; clean_id: string | null; has_photo: boolean; read_at: Date | null; created_at: Date; prop: string | null; day: string | null }[]>`
    select m.id, m.cleaner_id, m.sender_id, m.from_cleaner, m.body, m.clean_id, m.photo is not null as has_photo, m.read_at, m.created_at,
      c.property_id::text as prop, to_char(c.scheduled_date, 'YYYY-MM-DD') as day
    from crew_messages m left join cleans c on c.id = m.clean_id
    where m.cleaner_id = ${cleanerId} order by m.created_at desc limit 300`;
  const s = await db();
  const people = new Map((await s<{ id: string; name: string }[]>`select id, name from technicians where account_id = ${accountId}`).map((p) => [p.id, p.name]));
  const props = new Map((await s<{ id: string; name: string }[]>`select id::text, name from properties where account_id = ${accountId}`).map((p) => [p.id, p.name]));
  return rows.reverse().map((r) => ({
    id: r.id, cleaner_id: r.cleaner_id, sender_id: r.sender_id, sender: people.get(r.sender_id) ?? "", from_cleaner: r.from_cleaner, body: r.body,
    clean_id: r.clean_id, clean: r.clean_id && r.prop ? `${props.get(r.prop) ?? "Clean"} · ${new Date(r.day + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}` : null,
    photo: r.has_photo ? `/api/cleaning/messages/photo/${r.id}` : null, read_at: r.read_at?.toISOString() ?? null, created_at: r.created_at.toISOString(),
  }));
}

/** Marks the other side's messages in this conversation as read. */
export async function markRead(accountId: string, cleanerId: string, readerIsCleaner: boolean) {
  const t = await crewDb(accountId);
  await t`update crew_messages set read_at = now() where cleaner_id = ${cleanerId} and from_cleaner = ${!readerIsCleaner} and read_at is null`;
}

export async function unreadFor(me: Staff): Promise<number> {
  if (isHostSide(me)) {
    const t = await crewDb(me.account_id);
    return (await t<{ n: number }[]>`select count(*)::int as n from crew_messages where from_cleaner and read_at is null`)[0].n;
  }
  return (await cleanerInbox(me)).reduce((n, h) => n + h.unread, 0);
}

/** A cleaner's conversation with each host they work for, busiest first. */
export async function cleanerInbox(me: Staff) {
  const hosts = me.links?.length ? await hostLogins(me) : [{ as: me.id, accountId: me.account_id, host: me.account_name, name: me.name }];
  const out = await Promise.all(hosts.map(async (h) => {
    try {
      const t = await crewDb(h.accountId);
      const [u] = await t<{ n: number }[]>`select count(*)::int as n from crew_messages where cleaner_id = ${h.as} and not from_cleaner and read_at is null`;
      const [l] = await t<{ body: string; has_photo: boolean; from_cleaner: boolean; created_at: Date }[]>`
        select body, photo is not null as has_photo, from_cleaner, created_at from crew_messages where cleaner_id = ${h.as} order by created_at desc limit 1`;
      return { as: h.as, host: h.host, unread: u.n, last: l ? { body: l.body || (l.has_photo ? "Photo" : ""), fromCleaner: l.from_cleaner, at: l.created_at.toISOString() } : null };
    } catch { return { as: h.as, host: h.host, unread: 0, last: null }; }
  }));
  return out.sort((a, b) => (b.last?.at ?? "").localeCompare(a.last?.at ?? "") || a.host.localeCompare(b.host));
}

/**
 * The home a cleaner's message is about: the clean it was sent from, else the one they're cleaning now,
 * else their clean today. Null if none, so the alert just shows their name.
 */
async function propertyFor(accountId: string, cleanerId: string, cleanId: string | null): Promise<string | null> {
  const t = await crewDb(accountId);
  const [c] = cleanId
    ? await t<{ property_id: string }[]>`select property_id::text from cleans where id = ${cleanId}`
    : await t<{ property_id: string }[]>`select property_id::text from cleans where cleaner_id = ${cleanerId} and status not in ('cancelled', 'deleted')
        and (status = 'in_progress' or scheduled_date = current_date) order by (status = 'in_progress') desc, scheduled_date limit 1`;
  if (!c) return null;
  const s = await db();
  const [p] = await s<{ name: string }[]>`select name from properties where id = ${c.property_id} and account_id = ${accountId}`;
  return p?.name ?? null;
}

/** Saves a message and lets the other side know. */
export async function sendCrewMessage(me: Staff, input: { cleanerId: string; body: string; cleanId?: string | null; photo?: { data: Buffer; type: string } | null }) {
  const fromCleaner = !isHostSide(me);
  const crew = await crewOf(me.account_id);
  const cleaner = crew.find((c) => c.id === input.cleanerId);
  if (!cleaner) bad("That cleaner isn't on your team.", 404);
  if (fromCleaner && input.cleanerId !== me.id) bad("You can only message your host.", 403);
  const body = input.body.trim();
  if (!body && !input.photo) bad("Write a message or add a photo.");
  if (body.length > 2000) bad("That message is too long. Keep it under 2,000 characters.");
  const t = await crewDb(me.account_id);
  let cleanId: string | null = null;
  if (input.cleanId) {
    const [c] = await t<{ id: string }[]>`select id from cleans where id = ${input.cleanId}`;
    cleanId = c?.id ?? null;
  }
  const [m] = await t<{ id: string }[]>`insert into crew_messages (cleaner_id, sender_id, from_cleaner, body, clean_id, photo, photo_type)
    values (${input.cleanerId}, ${me.id}, ${fromCleaner}, ${body}, ${cleanId}, ${input.photo?.data ?? null}, ${input.photo?.type ?? null}) returning id`;
  const preview = body || "Sent a photo";
  // Alerts go out after the reply is sent back, so sending a message never waits on Apple's or Google's servers.
  const alert = async () => {
    if (fromCleaner) {
      const home = await propertyFor(me.account_id, me.id, cleanId);
      await send(me.account_id, await hostsOf(me.account_id), {
        kind: "crew_message", title: `${me.name} (cleaner)${home ? ` · ${home}` : ""}`, body: preview, url: `/cleaning/messages?c=${me.id}`,
      });
    } else {
      const account = await getAccount(me.account_id);
      await send(me.account_id, [cleaner!.id], { kind: "host_message", title: account?.name ?? "Your host", body: preview, url: `/cleaning/messages?as=${cleaner!.id}&open=1` }, { textLink: "main" });
    }
  };
  try { after(() => alert().catch((e) => console.error("message alert failed", e))); }
  catch { await alert().catch((e) => console.error("message alert failed", e)); } // not inside a web request
  return m.id;
}
