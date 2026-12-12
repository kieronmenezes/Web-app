import { db } from "./db";
import type { Staff } from "./auth";
import { accountProperties } from "./channels";
import { cleaningDb, generateCleans, requireCleaningPlan } from "./cleaning";
import { getAccount, isUsable, syncAccount } from "./billing";

/**
 * A cleaner who works for several hosts has a cleaning login at each one. These helpers look across all of them,
 * so the app can show every host's cleans and messages together.
 */

export type HostLogin = { as: string; accountId: string; host: string; name: string };

/** The cleaner's login at each host they work for (just this one for most people). Hosts whose subscription has lapsed are left out. */
export async function hostLogins(me: Staff): Promise<HostLogin[]> {
  const ids = me.links?.length ? me.links : [me.id];
  const s = await db();
  const rows = await s<{ id: string; account_id: string; host: string; name: string }[]>`
    select t.id, t.account_id, a.name as host, t.name from technicians t join accounts a on a.id = t.account_id
    where t.id = any(${ids}) and t.active order by a.name`;
  const out: HostLogin[] = [];
  for (const r of rows) {
    const a = await getAccount(r.account_id);
    if (!a || (!a.is_owner && !isUsable(await syncAccount(a)))) continue;
    out.push({ as: r.id, accountId: r.account_id, host: r.host, name: r.name });
  }
  return out;
}

const lastGen = new Map<string, number>();

export type MyClean = { id: string; as: string; host: string; property: string; property_id: string; scheduled_date: string; due_date: string | null; status: string;
  host_notes: string | null; guests: number | null; nights: number | null; checkout_time: string | null; checkin_time: string | null; tasks: number; tasks_done: number; finished_at: Date | null; started_at: Date | null };

/** The cleans assigned to this cleaner at one host. */
async function cleansAt(h: HostLogin, view: "today" | "open"): Promise<MyClean[]> {
  try { await requireCleaningPlan(h.accountId); } catch { return []; }
  if (Date.now() - (lastGen.get(h.accountId) ?? 0) > 2 * 60 * 1000) { lastGen.set(h.accountId, Date.now()); await generateCleans(h.accountId).catch(() => {}); }
  const props = await accountProperties(h.accountId);
  const ids = props.map((p) => p.id);
  if (!ids.length) return [];
  const name = new Map(props.map((p) => [p.id, p.name]));
  const t = await cleaningDb(h.accountId);
  const rows = await t<Omit<MyClean, "as" | "host" | "property">[]>`
    select c.id, c.property_id, to_char(c.scheduled_date, 'YYYY-MM-DD') as scheduled_date, to_char(c.due_date, 'YYYY-MM-DD') as due_date, c.status,
      c.host_notes, c.guests, c.nights, c.checkout_time, c.checkin_time, c.finished_at, c.started_at,
      (select count(*)::int from clean_tasks k where k.clean_id = c.id) as tasks,
      (select count(*)::int from clean_tasks k where k.clean_id = c.id and k.done) as tasks_done
    from cleans c
    where c.property_id = any(${ids}) and c.cleaner_id = ${h.as} and ${view === "today"
      ? t`((c.status in ('scheduled', 'in_progress') and c.scheduled_date <= current_date) or (c.status = 'done' and c.finished_at >= current_date))`
      : t`c.status in ('scheduled', 'in_progress') and c.scheduled_date <= current_date + 30`}
    order by c.scheduled_date, c.due_date nulls last limit 200`;
  return rows.map((r) => ({ ...r, as: h.as, host: h.host, property: name.get(r.property_id) ?? "" }));
}

/** Every host's cleans for this cleaner, in date order. */
export async function allMyCleans(me: Staff, view: "today" | "open") {
  const hosts = await hostLogins(me);
  const lists = await Promise.all(hosts.map((h) => cleansAt(h, view)));
  const cleans = lists.flat().sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date) || (a.due_date ?? "9").localeCompare(b.due_date ?? "9") || a.property.localeCompare(b.property));
  return { hosts: hosts.map((h) => ({ as: h.as, host: h.host })), cleans };
}
