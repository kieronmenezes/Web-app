import { db } from "./db";
import { cleaningDb } from "./cleaning";
import { getAccount } from "./billing";
import { twilio, twilioReady, portalUrl } from "./alerts";

/**
 * The morning cleaning text: each morning, at the time they chose, a host gets a text on their mobile with today's
 * cleans (home, check-out and check-in times, guests, cleaner), what still needs a cleaner, cleans left unfinished
 * from earlier days, and tomorrow's count. Sent by the regular sync, at most once a day per person.
 */

const SCHEMA = `
alter table technicians add column if not exists morning_text boolean not null default false;
alter table technicians add column if not exists morning_text_at text not null default '07:00';
create table if not exists morning_texts (
  staff_id uuid not null,
  day date not null,
  sent_at timestamptz not null default now(),
  primary key (staff_id, day)
);`;
let ready: Promise<unknown> | null = null;
async function sdb() { const s = await db(); ready ??= s.unsafe(SCHEMA).catch((e) => { ready = null; throw e; }); await ready; return s; }

export const TIMES = ["06:00", "06:30", "07:00", "07:30", "08:00", "08:30", "09:00", "09:30", "10:00"];
const ukNow = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, mins: Number(p.hour) * 60 + Number(p.minute) };
};
const minsOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const nice = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export async function morningSettings(staffId: string) {
  const s = await sdb();
  const [r] = await s<{ morning_text: boolean; morning_text_at: string; phone: string }[]>`select morning_text, morning_text_at, phone from technicians where id = ${staffId}`;
  return { on: !!r?.morning_text, time: r?.morning_text_at ?? "07:00", phone: r?.phone ?? "", ready: twilioReady() };
}
export async function saveMorningSettings(staffId: string, on: boolean, time: string) {
  const s = await sdb();
  await s`update technicians set morning_text = ${on}, morning_text_at = ${TIMES.includes(time) ? time : "07:00"} where id = ${staffId}`;
}

/** The text itself, for one account and day. */
export async function morningMessage(accountId: string, day: string): Promise<string> {
  const t = await cleaningDb(accountId);
  const s = await db();
  const rows = await t<{ property_id: string; scheduled_date: string; status: string; cleaner_id: string | null; checkout_time: string | null; checkin_time: string | null; guests: number | null; due_date: string | null }[]>`
    select property_id::text, to_char(scheduled_date, 'YYYY-MM-DD') as scheduled_date, status, cleaner_id::text, checkout_time, checkin_time, guests, to_char(due_date, 'YYYY-MM-DD') as due_date
    from cleans where status not in ('cancelled', 'deleted') and scheduled_date between ${addDays(day, -14)}::date and ${addDays(day, 1)}::date order by checkout_time nulls last, checkin_time nulls last`;
  const ids = [...new Set(rows.flatMap((r) => [r.property_id, r.cleaner_id].filter(Boolean) as string[]))];
  const props = new Map((await s<{ id: string; name: string }[]>`select id::text, name from properties where id::text = any(${ids})`).map((p) => [p.id, p.name]));
  const people = new Map((await s<{ id: string; name: string }[]>`select id::text, name from technicians where id::text = any(${ids})`).map((p) => [p.id, p.name.split(" ")[0]]));
  const today = rows.filter((r) => r.scheduled_date === day);
  const tomorrow = rows.filter((r) => r.scheduled_date === addDays(day, 1)).length;
  const missed = rows.filter((r) => r.scheduled_date < day && r.status === "scheduled").length;
  const unassigned = today.filter((r) => !r.cleaner_id && r.status !== "done").length;
  const lines: string[] = [];
  lines.push(today.length ? `TrustiHost cleaning, ${nice(day)}: ${today.length} clean${today.length === 1 ? "" : "s"} today.` : `TrustiHost cleaning, ${nice(day)}: no cleans today.`);
  for (const r of today.slice(0, 8)) {
    const bits = [
      r.checkout_time ? `out ${r.checkout_time}` : "",
      r.checkin_time ? `in ${r.checkin_time}` : r.due_date === day ? "guests arrive today" : "",
      r.guests ? `${r.guests} guest${r.guests === 1 ? "" : "s"}` : "",
      r.status === "done" ? "done" : r.cleaner_id ? people.get(r.cleaner_id) ?? "cleaner set" : "NO CLEANER",
    ].filter(Boolean);
    lines.push(`- ${props.get(r.property_id) ?? "A home"}: ${bits.join(", ")}`);
  }
  if (today.length > 8) lines.push(`...and ${today.length - 8} more.`);
  if (unassigned) lines.push(`${unassigned} still need${unassigned === 1 ? "s" : ""} a cleaner.`);
  if (missed) lines.push(`${missed} from earlier day${missed === 1 ? "" : "s"} not finished.`);
  lines.push(`Tomorrow: ${tomorrow || "no"} clean${tomorrow === 1 ? "" : "s"}.`);
  const a = await getAccount(accountId);
  lines.push(portalUrl("/cleaning", a?.subdomain ?? null));
  return lines.join("\n");
}

/** Sends the morning texts that are due for this account (called every few minutes by the sync). */
export async function morningTexts(accountId: string): Promise<number> {
  if (!twilioReady()) return 0;
  const s = await sdb();
  const people = await s<{ id: string; phone: string; morning_text_at: string }[]>`
    select id::text, phone, morning_text_at from technicians where account_id = ${accountId} and active and morning_text and phone <> ''`;
  if (!people.length) return 0;
  const now = ukNow();
  let sent = 0, text: string | null = null;
  for (const p of people) {
    const at = minsOf(p.morning_text_at);
    if (now.mins < at || now.mins > at + 180) continue; // only in the 3 hours after their time
    const [claim] = await s`insert into morning_texts (staff_id, day) values (${p.id}, ${now.day}) on conflict do nothing returning staff_id`;
    if (!claim) continue;
    try {
      text ??= await morningMessage(accountId, now.day);
      await twilio("Messages", { To: p.phone, Body: text.slice(0, 1500) });
      sent++;
    } catch (e) {
      await s`delete from morning_texts where staff_id = ${p.id} and day = ${now.day}`; // try again on the next run
      console.error("morning text failed", p.id, e);
    }
  }
  return sent;
}

/** A test text, straight away. */
export async function testMorningText(accountId: string, staffId: string) {
  const { phone, ready: ok } = await morningSettings(staffId);
  if (!ok) throw new Error("Texts aren't switched on for TrustiHost yet.");
  if (!phone) throw new Error("Add your mobile number first.");
  await twilio("Messages", { To: phone, Body: (await morningMessage(accountId, ukNow().day)).slice(0, 1500) });
}
