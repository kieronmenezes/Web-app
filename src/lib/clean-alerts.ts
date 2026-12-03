import { db } from "./db";
import { cleaningDb } from "./cleaning";
import { getAccount } from "./billing";
import { hostsOf, send } from "./notifications";

/** Notifications about cleans: who's doing which clean, what's changed, and what still needs a cleaner. */

const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const ukToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });

type CleanRow = { id: string; property_id: string; scheduled_date: string; due_date: string | null; status: string; cleaner_id: string | null };

export async function cleanRow(accountId: string, id: string): Promise<CleanRow | null> {
  const t = await cleaningDb(accountId);
  const [c] = await t<CleanRow[]>`select id, property_id, to_char(scheduled_date, 'YYYY-MM-DD') as scheduled_date, to_char(due_date, 'YYYY-MM-DD') as due_date, status, cleaner_id
    from cleans where id = ${id}`;
  return c ?? null;
}
async function propName(id: string) {
  const s = await db();
  const [p] = await s<{ name: string }[]>`select name from properties where id = ${id}`;
  return p?.name ?? "A property";
}
const when = (c: CleanRow) => `${day(c.scheduled_date)}${c.due_date ? c.due_date <= c.scheduled_date ? ", guests arrive the same day" : `, next guests ${day(c.due_date)}` : ""}`;
const cleanerUrl = (c: CleanRow, cleanerId: string) => `/cleaning/${c.id}?as=${cleanerId}`;

/** Compares a clean before and after a host's change, and tells the cleaners affected. */
export async function cleanChanged(accountId: string, before: CleanRow | null, after: CleanRow | null) {
  if (!after) return;
  const host = (await getAccount(accountId))?.name ?? "Your host";
  const name = await propName(after.property_id);
  const live = (c: CleanRow | null) => !!c && c.status !== "cancelled" && c.status !== "done";
  if (after.cleaner_id && live(after) && after.cleaner_id !== before?.cleaner_id)
    await send(accountId, [after.cleaner_id], { kind: "clean_update", title: `New clean from ${host}`, body: `${name} · ${when(after)}`, url: cleanerUrl(after, after.cleaner_id) }, { textLink: "main" });
  if (before?.cleaner_id && live(before) && before.cleaner_id !== after.cleaner_id)
    await send(accountId, [before.cleaner_id], { kind: "clean_update", title: `${host} took you off a clean`, body: `${name} · ${day(before.scheduled_date)} is no longer yours.`, url: "/cleaning" }, { textLink: "main" });
  if (after.cleaner_id && after.cleaner_id === before?.cleaner_id) {
    if (live(before) && after.status === "cancelled")
      await send(accountId, [after.cleaner_id], { kind: "clean_update", title: `Clean cancelled by ${host}`, body: `${name} · ${day(after.scheduled_date)} isn't needed any more.`, url: "/cleaning" }, { textLink: "main" });
    else if (live(after) && before && (before.scheduled_date !== after.scheduled_date || before.due_date !== after.due_date))
      await send(accountId, [after.cleaner_id], { kind: "clean_update", title: `Clean changed by ${host}`, body: `${name} is now ${when(after)}.`, url: cleanerUrl(after, after.cleaner_id) }, { textLink: "main" });
  }
}

/** New cleans from bookings: give them to the home's usual cleaner, or tell the host they need someone. */
export async function newAutoCleans(accountId: string, cleans: CleanRow[], opts: { firstRun?: boolean } = {}) {
  if (!cleans.length) return;
  const assigned = cleans.filter((c) => c.cleaner_id);
  const byCleaner = new Map<string, CleanRow[]>();
  for (const c of assigned) byCleaner.set(c.cleaner_id!, [...(byCleaner.get(c.cleaner_id!) ?? []), c]);
  const host = (await getAccount(accountId))?.name ?? "Your host";
  for (const [who, list] of byCleaner) {
    if (list.length === 1) { await cleanChanged(accountId, { ...list[0], cleaner_id: null }, list[0]); continue; }
    const names = await Promise.all(list.map(async (c) => `${await propName(c.property_id)} ${day(c.scheduled_date)}`));
    await send(accountId, [who], { kind: "clean_update", title: `${list.length} new cleans from ${host}`, body: names.slice(0, 5).join(", ") + (names.length > 5 ? ` and ${names.length - 5} more` : ""), url: `/cleaning?as=${who}` }, { textLink: "main" });
  }
  const open = cleans.filter((c) => !c.cleaner_id && c.scheduled_date <= addDays(ukToday(), 30));
  // The first time cleans are made for an account there's a backlog: the board shows it, no need to announce it.
  if (!open.length || opts.firstRun || !(await usesCleaning(accountId))) return;
  const names = await Promise.all(open.map(async (c) => `${await propName(c.property_id)} ${day(c.scheduled_date)}`));
  await send(accountId, await hostsOf(accountId), {
    kind: "clean_needed",
    title: open.length === 1 ? "A clean needs a cleaner" : `${open.length} cleans need a cleaner`,
    body: names.slice(0, 4).join(", ") + (names.length > 4 ? ` and ${names.length - 4} more` : "") + ". Tip: set a usual cleaner for each home and new cleans are given to them automatically.",
    url: "/cleaning",
    dedupe: `needed:${open.map((c) => c.id).sort().join(",").slice(0, 400)}`,
  });
}

/** A booking was cancelled, so its clean was cancelled: tell the cleaner who had it. */
export async function autoCancelled(accountId: string, c: CleanRow) {
  if (!c.cleaner_id) return;
  const host = (await getAccount(accountId))?.name ?? "Your host";
  await send(accountId, [c.cleaner_id], { kind: "clean_update", title: `Clean cancelled by ${host}`, body: `${await propName(c.property_id)} · ${day(c.scheduled_date)}: the booking was cancelled, so this clean isn't needed.`, url: "/cleaning", dedupe: `cancelled:${c.id}` }, { textLink: "main" });
}

/** A cleaner finished: tell the hosts the home is guest ready. */
export async function guestReady(accountId: string, c: { id: string; property: string; cleaner: string; minutes: number | null; score: number | null; restock: number; damage: number }) {
  const bits = [
    c.minutes ? `${c.minutes} min` : null,
    c.score !== null ? `Ghost Frame match ${c.score}%` : null,
    c.restock ? `${c.restock} to restock` : null,
    c.damage ? `${c.damage} issue${c.damage === 1 ? "" : "s"} reported` : null,
  ].filter(Boolean).join(" · ");
  await send(accountId, await hostsOf(accountId), { kind: "clean_done", title: `${c.property} is guest ready ✓`, body: `Cleaned by ${c.cleaner}${bits ? ` (${bits})` : ""}.`, url: `/cleaning/${c.id}` });
}

/** Hosts who don't use the Cleaning Portal (nobody on their cleaning team) never get cleaning alerts. */
async function usesCleaning(accountId: string) {
  const s = await db();
  const [r] = await s`select 1 from technicians where account_id = ${accountId} and active and (cleaning_only or is_cleaner) limit 1`;
  return !!r;
}

const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/**
 * Runs from the half-hourly cron.
 * - From 7am UK time: each cleaner gets a summary of today's cleans (once a day, per host).
 * - From 9am: hosts hear about cleans today or tomorrow that still have no cleaner (once per clean per day).
 */
export async function scheduledCleanAlerts(accountId: string) {
  const hour = Number(new Date().toLocaleString("en-GB", { timeZone: "Europe/London", hour: "2-digit", hour12: false }));
  const today = ukToday();
  const t = await cleaningDb(accountId);
  const s = await db();
  const props = new Map((await s<{ id: string; name: string }[]>`select id::text, name from properties where account_id = ${accountId}`).map((p) => [p.id, p.name]));
  if (!props.size) return;
  const ids = [...props.keys()];
  if (hour >= 7) {
    const rows = await t<{ cleaner_id: string; property_id: string; due_date: string | null }[]>`
      select cleaner_id, property_id::text, to_char(due_date, 'YYYY-MM-DD') as due_date from cleans
      where property_id::text = any(${ids}) and cleaner_id is not null and status in ('scheduled', 'in_progress') and scheduled_date = ${today}::date order by due_date nulls last`;
    const by = new Map<string, (typeof rows)[number][]>();
    for (const r of rows) by.set(r.cleaner_id, [...(by.get(r.cleaner_id) ?? []), r]);
    const host = (await getAccount(accountId))?.name ?? "Your host";
    for (const [cleaner, list] of by) {
      const urgent = list.filter((r) => r.due_date === today).length;
      await send(accountId, [cleaner], {
        kind: "daily_summary",
        title: `Today for ${host}: ${list.length} clean${list.length === 1 ? "" : "s"}`,
        body: list.map((r) => props.get(r.property_id)).join(", ") + (urgent ? `. ${urgent} with guests arriving today.` : "."),
        url: `/cleaning?as=${cleaner}`, dedupe: `summary:${today}`,
      }, { textLink: "main" });
    }
  }
  if (hour >= 9 && (await usesCleaning(accountId))) {
    const open = await t<CleanRow[]>`select id, property_id::text, to_char(scheduled_date, 'YYYY-MM-DD') as scheduled_date, to_char(due_date, 'YYYY-MM-DD') as due_date, status, cleaner_id
      from cleans where property_id::text = any(${ids}) and cleaner_id is null and status = 'scheduled' and scheduled_date between ${today}::date and ${addDays(today, 1)}::date`;
    if (open.length) {
      const names = open.map((c) => `${props.get(c.property_id)} ${c.scheduled_date === today ? "today" : "tomorrow"}`);
      await send(accountId, await hostsOf(accountId), {
        kind: "clean_needed", title: `Still no cleaner: ${open.length} clean${open.length === 1 ? "" : "s"} soon`,
        body: names.join(", ") + ".", url: "/cleaning", dedupe: `soon:${today}`,
      });
    }
  }
}
