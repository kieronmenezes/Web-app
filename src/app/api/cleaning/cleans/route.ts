import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { accountProperties } from "@/lib/channels";
import { cleaningDb, generateCleans, guestsOf, requireCleaningPlan, timeOf } from "@/lib/cleaning";
import { techNames } from "@/lib/issues";
import { after } from "next/server";
import { cleanChanged, cleanRow } from "@/lib/clean-alerts";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const lastGen = new Map<string, number>();

/**
 * The cleaning board, created automatically from bookings.
 * view=today: today's turnovers (plus overdue ones); view=open: everything still to do in the next 30 days;
 * view=done: every finished clean; view=past: cleans finished before today (the Past cleans section).
 */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true });
  await requireCleaningPlan(me.account_id);
  const q = new URL(req.url).searchParams;
  if (q.get("refresh") === "1" || Date.now() - (lastGen.get(me.account_id) ?? 0) > 2 * 60 * 1000) { lastGen.set(me.account_id, Date.now()); await generateCleans(me.account_id); }
  const v = q.get("view");
  const view = v === "done" || v === "today" || v === "past" ? v : "open";
  const mine = q.get("mine") === "1" || me.cleaning_only; // cleaning-only logins only ever see their own cleans
  const props = await accountProperties(me.account_id);
  const name = new Map(props.map((p) => [p.id, p.name]));
  const ids = props.map((p) => p.id);
  if (!ids.length) return json({ cleans: [], properties: [] });
  const t = await cleaningDb(me.account_id);
  const rows = await t<{ id: string; property_id: string; scheduled_date: string; due_date: string | null; status: string; cleaner_id: string | null; host_notes: string | null; guests: number | null; nights: number | null; guest_name: string | null; auto_key: string | null; checkout_time: string | null; checkin_time: string | null; finished_at: Date | null; started_at: Date | null; tasks: number; tasks_done: number; restock: number; ghost_score: number | null; ghost_checks: number }[]>`
    select c.id, c.property_id, to_char(c.scheduled_date, 'YYYY-MM-DD') as scheduled_date, to_char(c.due_date, 'YYYY-MM-DD') as due_date, c.status, c.cleaner_id,
      c.host_notes, c.guests, c.nights, c.guest_name, c.auto_key, c.checkout_time, c.checkin_time, c.finished_at, c.started_at,
      (select round(avg((m.ai->>'score')::int))::int from clean_media m where m.clean_id = c.id and m.stage = 'ghost' and m.ai is not null) as ghost_score,
      (select count(*)::int from clean_media m where m.clean_id = c.id and m.stage = 'ghost' and m.ai->>'verdict' = 'check') as ghost_checks,
      (select count(*)::int from clean_tasks k where k.clean_id = c.id) as tasks,
      (select count(*)::int from clean_tasks k where k.clean_id = c.id and k.done) as tasks_done,
      (select count(*)::int from inventory_counts i where i.clean_id = c.id and i.count < i.par) as restock
    from cleans c
    where c.property_id = any(${ids}) and (${view === "done" ? t`c.status = 'done'` : view === "past" ? t`c.status = 'done' and c.finished_at < current_date` : view === "today" ? t`(c.status in ('scheduled', 'in_progress') and c.scheduled_date <= current_date) or (c.status = 'done' and c.finished_at >= current_date)` : t`c.status in ('scheduled', 'in_progress') and c.scheduled_date <= current_date + 30`})
      and ${mine ? t`c.cleaner_id = ${me.id}` : t`true`}
    order by ${view === "done" || view === "past" ? t`c.finished_at desc nulls last` : t`c.scheduled_date, c.checkout_time nulls last, c.due_date nulls last`} limit ${view === "past" ? 500 : 200}`;
  const names = await techNames(rows.map((r) => r.cleaner_id));
  const s = await db();
  const team = me.is_admin ? await s<{ id: string; name: string; is_cleaner: boolean; cleaning_only: boolean }[]>`
    select id, name, is_cleaner, cleaning_only from technicians where account_id = ${me.account_id} and active and not maintenance_only order by cleaning_only desc, is_cleaner desc, name` : [];
  return json({
    cleans: rows.map((r) => ({ ...r, guest_name: me.cleaning_only ? null : r.guest_name, property: name.get(r.property_id) ?? "", cleaner: r.cleaner_id ? names.get(r.cleaner_id) ?? null : null })),
    properties: me.cleaning_only ? [] : props.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name })),
    team,
  });
});

/** Admin adds a clean by hand (deep clean, mid-stay clean, a booking the Channel Manager doesn't know about). */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  await requireCleaningPlan(me.account_id);
  const body = await req.json().catch(() => ({}));
  const propertyId = str(body.propertyId, 40, "Property");
  const date = str(body.date, 10, "Date");
  const due = str(body.dueDate, 10, "Next check-in", false);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (due && !/^\d{4}-\d{2}-\d{2}$/.test(due))) bad("Enter dates as YYYY-MM-DD.");
  const props = await accountProperties(me.account_id);
  if (!props.some((p) => p.id === propertyId)) bad("Choose one of your properties.", 404);
  const cleaner = typeof body.cleanerId === "string" && body.cleanerId ? body.cleanerId : null;
  if (cleaner) { const s = await db(); const [ok] = await s`select 1 from technicians where id = ${cleaner} and account_id = ${me.account_id} and active and not maintenance_only`; if (!ok) bad("Choose someone on your cleaning team."); }
  const t = await cleaningDb(me.account_id);
  const guests = guestsOf(body.guests);
  const checkout = timeOf(body.checkoutTime, "check-out");
  const checkin = timeOf(body.checkinTime, "check-in");
  const [c] = await t<{ id: string }[]>`insert into cleans (property_id, scheduled_date, due_date, host_notes, cleaner_id, guests, checkout_time, checkin_time)
    values (${propertyId}, ${date}, ${due || null}, ${str(body.notes, 2000, "Notes", false) || null}, ${cleaner}, ${guests}, ${checkout}, ${checkin}) returning id`;
  if (cleaner) { const row = await cleanRow(me.account_id, c.id); after(() => cleanChanged(me.account_id, null, row).catch((e) => console.error("clean alert failed", e))); }
  return json({ id: c.id }, 201);
});
