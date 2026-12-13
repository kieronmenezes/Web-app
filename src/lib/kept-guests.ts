import { db } from "./db";
import { HttpError } from "./errors";
import { channelDb } from "./channels";
import { plans } from "./best-bookings";
import { guestLanguage, inboxDb, sendMessage } from "./inbox";

/**
 * Best Bookings → welcome questions. Guests whose stay Best Bookings keeps get a friendly message a few days before
 * arrival, asking what helps the host give them a great stay (arrival time, who's coming, the occasion, anything to have
 * ready). Sent once per stay, through the booking site's own messaging, in the guest's language.
 * Stays being passed on to another host aren't sent this: Host Connect looks after those guests.
 */

export const DEFAULT_MESSAGE = `Hi {first_name}, we're really looking forward to welcoming you to {home} on {check_in}!

To help us get everything just right, could you let us know:
1. Roughly what time you expect to arrive?
2. Who's coming (adults, children, any pets)?
3. What brings you here: a celebration, work or a holiday?
4. Anything we can have ready for you, such as a cot, extra towels or local recommendations?

Just reply here and we'll take care of the rest.`;

const SCHEMA = `
create table if not exists kept_guest_settings (
  account_id uuid primary key,
  enabled boolean not null default false,
  days_before int not null default 5,
  message text not null default '',
  updated_at timestamptz not null default now()
);
`;
let ready: Promise<void> | null = null;
async function sdb() {
  const s = await db();
  if (!ready) ready = s.unsafe(SCHEMA).then(() => undefined).catch((e) => { ready = null; throw e; });
  await ready;
  return s;
}
const SENT = `create table if not exists kept_guest_sent (booking_id uuid primary key, thread_id uuid, sent_at timestamptz not null default now());`;

export type KeptSettings = { enabled: boolean; days_before: number; message: string };
export async function keptSettings(accountId: string): Promise<KeptSettings> {
  const s = await sdb();
  const [r] = await s<KeptSettings[]>`select enabled, days_before, message from kept_guest_settings where account_id = ${accountId}`;
  return r ? { ...r, message: r.message || DEFAULT_MESSAGE } : { enabled: false, days_before: 5, message: DEFAULT_MESSAGE };
}
export async function saveKeptSettings(accountId: string, b: Record<string, unknown>) {
  const cur = await keptSettings(accountId);
  const days = b.days_before === undefined ? cur.days_before : Number(b.days_before);
  if (!Number.isInteger(days) || days < 1 || days > 30) throw new HttpError(400, "Send it between 1 and 30 days before arrival.");
  const message = typeof b.message === "string" ? b.message.trim().slice(0, 1500) : cur.message;
  if (message.length < 20) throw new HttpError(400, "Write a slightly longer message.");
  const enabled = typeof b.enabled === "boolean" ? b.enabled : cur.enabled;
  const s = await sdb();
  await s`insert into kept_guest_settings (account_id, enabled, days_before, message) values (${accountId}, ${enabled}, ${days}, ${message})
    on conflict (account_id) do update set enabled = excluded.enabled, days_before = excluded.days_before, message = excluded.message, updated_at = now()`;
  return { enabled, days_before: days, message };
}

const fill = (tpl: string, v: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m);
const nice = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** Sends the welcome questions to kept guests arriving within the window. Run by the cron; safe to run often. */
export async function sendKeptQuestions(accountId: string) {
  const st = await keptSettings(accountId);
  if (!st.enabled) return { sent: 0 };
  const t = await channelDb(accountId);
  await t.unsafe(SENT);
  const it = await inboxDb(accountId).catch(() => null);
  if (!it) return { sent: 0 };
  const today = new Date().toISOString().slice(0, 10);
  const until = new Date(Date.now() + st.days_before * 864e5).toISOString().slice(0, 10);
  const { plans: list } = await plans(accountId);
  let sent = 0;
  for (const g of list) {
    for (const x of g.stays) {
      if (x.decision !== "keep" || x.check_in <= today || x.check_in > until) continue;
      const [done] = await t<{ n: number }[]>`select count(*)::int as n from kept_guest_sent where booking_id = ${x.id}`;
      if (done?.n) continue;
      // The guest's conversation on the booking site: same listing and dates.
      const [th] = await it<{ id: string; guest_name: string | null }[]>`
        select id, guest_name from inbox_threads where property_id = ${x.listing_id} and check_in = ${x.check_in} and check_out = ${x.check_out}
          and coalesce(reservation_status, '') !~* 'cancel' order by last_message_at desc nulls last limit 1`;
      if (!th) continue; // no conversation yet (e.g. a direct booking): try again next run
      const first = (th.guest_name || x.guest || "").trim().split(/\s+/)[0] || "there";
      const text = fill(st.message, { first_name: first, home: g.name, check_in: nice(x.check_in) });
      try {
        const lang = await guestLanguage(accountId, th.id).catch(() => null);
        await sendMessage(accountId, th.id, text, "TrustiHost (welcome questions)", lang);
        await t`insert into kept_guest_sent (booking_id, thread_id) values (${x.id}, ${th.id}) on conflict do nothing`;
        sent++;
      } catch (e) { console.error("welcome questions not sent", accountId, x.id, (e as Error).message); }
    }
  }
  return { sent };
}

/** For the Best Bookings page: settings, and which kept stays have had the questions. */
export async function keptOverview(accountId: string) {
  const t = await channelDb(accountId);
  await t.unsafe(SENT);
  const sent = await t<{ booking_id: string; sent_at: Date }[]>`select booking_id::text, sent_at from kept_guest_sent where sent_at > now() - interval '120 days'`;
  return { settings: await keptSettings(accountId), sent: Object.fromEntries(sent.map((r) => [r.booking_id, r.sent_at.toISOString()])) };
}
