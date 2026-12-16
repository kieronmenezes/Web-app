import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { cleaningDb, finishProblems, loadClean, mediaUrl, requireCleaningPlan, ensureTemplates, roomRefs, guestsOf, timeOf } from "@/lib/cleaning";
import { techNames } from "@/lib/issues";
import { after } from "next/server";
import { cleanChanged, cleanRow } from "@/lib/clean-alerts";
import { markRead } from "@/lib/notifications";

export const dynamic = "force-dynamic";

/** Everything a cleaner needs for one clean: focus notes, checklist, videos/photos and the inventory count. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(false, { cleaning: true });
  await requireCleaningPlan(me.account_id);
  const { id } = await ctx.params;
  const { t, clean } = await loadClean(me, id);
  await markRead([me.id], { urlPrefix: `/cleaning/${id}` }).catch(() => {});
  const s = await db();
  const [prop] = await s<{ name: string; city: string; address: string; notes: string }[]>`select name, city, address, notes from properties where id = ${clean.property_id}`;
  const [c] = await t<Record<string, unknown>[]>`select id, property_id, to_char(scheduled_date, 'YYYY-MM-DD') as scheduled_date, to_char(due_date, 'YYYY-MM-DD') as due_date,
    status, cleaner_id, host_notes, guests, nights, guest_name, checkout_time, checkin_time, started_at, finished_at, finish_note, auto_key from cleans where id = ${id}`;
  await ensureTemplates(t, clean.property_id);
  const tasks = await t`select id, section, label, kind, required, done, done_at, done_by, note from clean_tasks where clean_id = ${id} order by position`;
  const preview = tasks.length ? [] : await t`select section, label, kind, required from checklist_items where property_id = ${clean.property_id} order by position`;
  const media = await t<{ id: string; task_id: string | null; stage: string; kind: string; mime: string; section: string | null; ai: unknown; created_at: Date }[]>`select id, task_id, stage, kind, mime, section, ai, created_at from clean_media where clean_id = ${id} order by created_at`;
  const inventory = await t<{ id: string; name: string; par: number; unit: string }[]>`select id, name, par, unit from inventory_items where property_id = ${clean.property_id} order by position`;
  const counts = await t<{ item_id: string; count: number }[]>`select item_id, count from inventory_counts where clean_id = ${id}`;
  // Focus: what happened during the guests' stay
  const stayFrom = c.scheduled_date && c.nights ? (await t<{ d: string }[]>`select to_char(${c.scheduled_date as string}::date - ${c.nights as number}::int, 'YYYY-MM-DD') as d`)[0].d : null;
  const reported = await t<{ id: string; title: string; status: string; created_at: Date }[]>`
    select id, title, status, created_at from issues where property_id = ${clean.property_id}
      and (status not in ('fixed', 'resolved') or created_at >= coalesce(${stayFrom}::date, current_date - 14))
    order by created_at desc limit 10`;
  const [prev] = await t<{ id: string }[]>`select id from cleans where property_id = ${clean.property_id} and status = 'done' and id <> ${id} order by finished_at desc limit 1`;
  const lastLow = prev ? await t<{ name: string; count: number; par: number }[]>`select name, count, par from inventory_counts where clean_id = ${prev.id} and count < par order by name` : [];
  const names = await techNames([c.cleaner_id as string | null, ...tasks.map((k) => k.done_by as string | null)]);
  const team = me.is_admin ? await s<{ id: string; name: string; is_cleaner: boolean; cleaning_only: boolean }[]>`select id, name, is_cleaner, cleaning_only from technicians where account_id = ${me.account_id} and active order by cleaning_only desc, is_cleaner desc, name` : [];
  if (me.cleaning_only) c.guest_name = null;
  return json({
    clean: { ...c, cleaner: c.cleaner_id ? names.get(c.cleaner_id as string) ?? null : null },
    property: prop,
    tasks: tasks.map((k) => ({ ...k, done_by_name: k.done_by ? names.get(k.done_by as string) ?? null : null, media: media.filter((m) => m.task_id === k.id).map((m) => ({ ...m, url: mediaUrl(m.id, me.account_id) })) })),
    preview,
    media: media.map((m) => ({ ...m, url: mediaUrl(m.id, me.account_id) })),
    inventory: inventory.map((i) => ({ ...i, count: counts.find((x) => x.item_id === i.id)?.count ?? null })),
    focus: { reported, lastLow },
    problems: c.status === "in_progress" ? await finishProblems(t, id, clean.property_id) : [],
    team,
    refs: await roomRefs(t, me.account_id, clean.property_id),
    minutes: c.started_at ? Math.round(((c.finished_at ? new Date(c.finished_at as string).getTime() : Date.now()) - new Date(c.started_at as string).getTime()) / 60000) : null,
  });
});

/** Admin: assign a cleaner, add notes for the cleaner, move or cancel a clean. */
export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  await requireCleaningPlan(me.account_id);
  const { id } = await ctx.params;
  const { t } = await loadClean(me, id);
  const body = await req.json().catch(() => ({}));
  const before = await cleanRow(me.account_id, id);
  if (body.cleanerId !== undefined) {
    const cleaner = body.cleanerId || null;
    if (cleaner) { const s = await db(); const [ok] = await s`select 1 from technicians where id = ${cleaner} and account_id = ${me.account_id} and active and not maintenance_only`; if (!ok) bad("Choose someone on your cleaning team."); }
    await t`update cleans set cleaner_id = ${cleaner} where id = ${id}`;
  }
  if (body.hostNotes !== undefined) await t`update cleans set host_notes = ${str(body.hostNotes, 2000, "Notes", false) || null} where id = ${id}`;
  if (body.date !== undefined) { const d = str(body.date, 10, "Date"); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) bad("Enter the date as YYYY-MM-DD."); await t`update cleans set scheduled_date = ${d} where id = ${id}`; }
  if (body.dueDate !== undefined) { const d = str(body.dueDate, 10, "Next check-in", false); if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) bad("Enter the date as YYYY-MM-DD."); await t`update cleans set due_date = ${d || null} where id = ${id}`; }
  if (body.guests !== undefined) await t`update cleans set guests = ${guestsOf(body.guests)} where id = ${id}`;
  if (body.checkoutTime !== undefined) await t`update cleans set checkout_time = ${timeOf(body.checkoutTime, "check-out")} where id = ${id}`;
  if (body.checkinTime !== undefined) await t`update cleans set checkin_time = ${timeOf(body.checkinTime, "check-in")} where id = ${id}`;
  if (body.cancel === true) await t`update cleans set status = 'cancelled' where id = ${id} and status <> 'done'`;
  if (body.reopen === true) await t`update cleans set status = 'in_progress', finished_at = null, ready_alerted = false where id = ${id} and status = 'done'`;
  // Tell the cleaners affected (new clean, taken off, moved or cancelled).
  const now = await cleanRow(me.account_id, id);
  after(() => cleanChanged(me.account_id, before, now).catch((e) => console.error("clean alert failed", e)));
  return json({ ok: true });
});

/** Admin: delete a clean (past, current or future). Cleans made from bookings are kept as 'deleted'
 *  so the booking sync doesn't create them again; cleans added by hand are removed completely. */
export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  await requireCleaningPlan(me.account_id);
  const { id } = await ctx.params;
  const { t } = await loadClean(me, id);
  const before = await cleanRow(me.account_id, id);
  const [row] = await t<{ auto_key: string | null }[]>`select auto_key from cleans where id = ${id}`;
  if (row?.auto_key) await t`update cleans set status = 'deleted' where id = ${id}`;
  else await t`delete from cleans where id = ${id}`;
  // Let the cleaner know if a clean they were due to do has gone.
  if (before && before.cleaner_id && (before.status === "scheduled" || before.status === "in_progress")) {
    const gone = { ...before, status: "cancelled" };
    after(() => cleanChanged(me.account_id, before, gone).catch((e) => console.error("clean alert failed", e)));
  }
  return json({ ok: true });
});
