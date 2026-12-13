import { HttpError, photoUrl } from "./auth";
import { cleaningDb, mediaUrl } from "./cleaning";
import { tenantDb } from "./tenant";
import { techNames } from "./issues";
import { homesOf, type Landlord } from "./landlords";

/**
 * Read-only views of cleaning and maintenance for a landlord's own homes, shown in the Landlord Portal only when the host
 * has switched them on for that landlord. Only what an owner needs: dates, status, photos, supplies, repairs and costs.
 * Never guest contact details, team phone numbers or internal notes.
 */

const ukToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const first = (n: string | undefined) => (n ? n.trim().split(/\s+/)[0] : null);

export async function landlordCleaning(l: Landlord) {
  if (!l.see_cleaning) throw new HttpError(403, "Your property manager hasn't shared cleaning with you.");
  const homes = await homesOf(l.id);
  if (!homes.length) return { cleans: [] };
  const name = new Map(homes.map((h) => [h.id, h.name]));
  const t = await cleaningDb(l.account_id);
  const today = ukToday();
  const rows = await t<{ id: string; property_id: string; date: string; due: string | null; status: string; cleaner_id: string | null; started_at: Date | null; finished_at: Date | null;
    finish_note: string | null; tasks: number; done: number; damage: number }[]>`
    select c.id, c.property_id::text, to_char(c.scheduled_date, 'YYYY-MM-DD') as date, to_char(c.due_date, 'YYYY-MM-DD') as due, c.status, c.cleaner_id::text,
      c.started_at, c.finished_at, c.finish_note,
      (select count(*)::int from clean_tasks k where k.clean_id = c.id) as tasks,
      (select count(*)::int from clean_tasks k where k.clean_id = c.id and k.done) as done,
      (select count(*)::int from clean_media m where m.clean_id = c.id and m.stage = 'damage') as damage
    from cleans c where c.property_id::text = any(${homes.map((h) => h.id)}) and c.status not in ('cancelled', 'deleted')
      and c.scheduled_date between ${addDays(today, -60)}::date and ${addDays(today, 30)}::date
    order by c.scheduled_date desc, c.property_id`;
  const ids = rows.map((r) => r.id);
  const media = ids.length ? await t<{ id: string; clean_id: string; stage: string }[]>`
    select id, clean_id, stage from (select id, clean_id, stage, row_number() over (partition by clean_id order by (stage = 'damage') desc, created_at desc) as n
      from clean_media where clean_id = any(${ids}) and kind = 'photo' and stage in ('after', 'ghost', 'damage')) x where n <= 8` : [];
  const low = ids.length ? await t<{ clean_id: string; name: string; count: number; par: number; unit: string }[]>`
    select clean_id, name, count, par, unit from inventory_counts where clean_id = any(${ids}) and count < par order by name` : [];
  const who = await techNames(rows.map((r) => r.cleaner_id));
  return {
    cleans: rows.map((r) => ({
      id: r.id, property: name.get(r.property_id) ?? "", date: r.date, next_guests: r.due, status: r.status,
      cleaner: first(r.cleaner_id ? who.get(r.cleaner_id) : undefined), started_at: r.started_at, finished_at: r.finished_at, note: r.finish_note,
      tasks: r.tasks, done: r.done, damage: r.damage,
      photos: media.filter((m) => m.clean_id === r.id).map((m) => ({ url: mediaUrl(m.id, l.account_id), damage: m.stage === "damage" })),
      low: low.filter((x) => x.clean_id === r.id).map((x) => ({ name: x.name, count: x.count, par: x.par, unit: x.unit })),
    })),
  };
}

export async function landlordMaintenance(l: Landlord) {
  if (!l.see_maintenance) throw new HttpError(403, "Your property manager hasn't shared maintenance with you.");
  const homes = await homesOf(l.id);
  if (!homes.length) return { jobs: [] };
  const name = new Map(homes.map((h) => [h.id, h.name]));
  const t = await tenantDb(l.account_id);
  const rows = await t<{ id: string; ref: number; property_id: string; category: string; title: string; severity: string; status: string; assigned_tech_id: string | null;
    fix_note: string | null; fix_cost: string | null; created_at: Date; closed_at: Date | null }[]>`
    select id, ref, property_id::text, category, title, severity, status, assigned_tech_id::text, fix_note, fix_cost, created_at, closed_at from issues
    where property_id::text = any(${homes.map((h) => h.id)}) and (status not in ('fixed', 'resolved') or created_at > now() - interval '365 days')
    order by (status in ('fixed', 'resolved')), created_at desc limit 300`;
  const ids = rows.map((r) => r.id);
  const photos = ids.length ? await t<{ id: string; issue_id: string; kind: string }[]>`
    select id, issue_id, kind from (select id, issue_id, kind, row_number() over (partition by issue_id order by created_at) as n from photos where issue_id = any(${ids})) x where n <= 6` : [];
  const who = await techNames(rows.map((r) => r.assigned_tech_id));
  return {
    jobs: rows.map((r) => ({
      id: r.id, ref: r.ref, property: name.get(r.property_id) ?? "", category: r.category, title: r.title, severity: r.severity, status: r.status,
      technician: first(r.assigned_tech_id ? who.get(r.assigned_tech_id) : undefined), fix_note: r.fix_note, cost: r.fix_cost === null ? null : Math.round(Number(r.fix_cost) * 100),
      reported: r.created_at, closed: r.closed_at,
      photos: photos.filter((p) => p.issue_id === r.id).map((p) => ({ url: photoUrl(p.id, l.account_id), fix: p.kind === "fix" })),
    })),
  };
}
