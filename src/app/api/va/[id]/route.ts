import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { send } from "@/lib/notifications";
import { PRIORITIES, STATUSES, note, requireVa, team, vaDb } from "@/lib/va";

export const dynamic = "force-dynamic";

const desk = async (ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  if (me.cleaning_only || me.maintenance_only) bad("VA Desk isn't part of your login.", 403);
  await requireVa(me.account_id);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Ticket not found.", 404);
  const t = await vaDb(me.account_id);
  const [k] = await t<{ id: string; ref: number; kind: string; title: string; status: string; assignee: string | null; created_by: string | null }[]>`
    select id, ref::int as ref, kind, title, status, assignee, created_by from va_tickets where id = ${id} and account_id = ${me.account_id}`;
  if (!k) bad("Ticket not found.", 404);
  return { me, t, k };
};

/** The ticket's checklist and activity. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { t, k } = await desk(ctx);
  const items = await t`select id, text, done from va_items where ticket_id = ${k.id} order by position, created_at`;
  const notes = await t`select id, tech_id, who, body, system, created_at from va_notes where ticket_id = ${k.id} order by created_at`;
  return json({ items, notes });
});

const STATUS_WORD: Record<string, string> = { open: "Open", progress: "In progress", waiting: "Waiting", done: "Done" };

/** Change status, who it's with, priority, due time, title or description. */
export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { me, t, k } = await desk(ctx);
  const b = await req.json().catch(() => ({}));
  const log: string[] = [];
  if (typeof b.status === "string") {
    if (!(STATUSES as readonly string[]).includes(b.status)) bad("Unknown status.");
    if (b.status !== k.status) {
      await t`update va_tickets set status = ${b.status}, done_at = ${b.status === "done" ? new Date() : null}, done_note = ${b.status === "done" ? `Closed by ${me.name}` : null} where id = ${k.id}`;
      log.push(`set the status to ${STATUS_WORD[b.status]}`);
    }
  }
  if (b.assignee !== undefined) {
    const people = await team(me.account_id);
    const to = b.assignee === "me" ? me.id : b.assignee;
    if (to !== null && !people.some((p) => p.id === to)) bad("That person isn't on your team.");
    if (to !== k.assignee) {
      await t`update va_tickets set assignee = ${to}, status = case when ${to}::uuid is not null and status = 'open' then 'progress' else status end where id = ${k.id}`;
      log.push(to === me.id ? "took this ticket" : to ? `gave this to ${people.find((p) => p.id === to)?.name}` : "unassigned this ticket");
      if (to && to !== me.id) await send(me.account_id, [to], { kind: "va_ticket", title: `VA-${k.ref}: ${k.title}`, body: `${me.name} gave you this ticket.`, url: `/va?t=${k.id}`, dedupe: `va:${k.id}:${to}:${Date.now()}` }).catch(() => {});
    }
  }
  if (typeof b.priority === "string") {
    if (!(PRIORITIES as readonly string[]).includes(b.priority)) bad("Unknown priority.");
    await t`update va_tickets set priority = ${b.priority} where id = ${k.id}`;
    log.push(`set the priority to ${b.priority}`);
  }
  if (b.due_at !== undefined) {
    const due = b.due_at && !Number.isNaN(Date.parse(b.due_at)) ? new Date(b.due_at) : null;
    await t`update va_tickets set due_at = ${due} where id = ${k.id}`;
    log.push(due ? "changed the due time" : "removed the due time");
  }
  if (typeof b.title === "string" && b.title.trim() && (k.kind === "task" || k.kind === "todo")) {
    await t`update va_tickets set title = ${b.title.trim().slice(0, 200)} where id = ${k.id}`;
    log.push("renamed the ticket");
  }
  if (typeof b.body === "string" && (k.kind === "task" || k.kind === "todo")) {
    await t`update va_tickets set body = ${b.body.slice(0, 8000)} where id = ${k.id}`;
  }
  await t`update va_tickets set updated_at = now() where id = ${k.id}`;
  if (log.length) await note(t, k.id, `${me.name} ${log.join(", ")}.`, null, true);
  return json({ ok: true });
});

/** Notes and checklist items. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { me, t, k } = await desk(ctx);
  const b = await req.json().catch(() => ({}));
  if (b.action === "note") {
    const text = typeof b.body === "string" ? b.body.trim() : "";
    if (!text) bad("Write a note first.");
    await note(t, k.id, text, { id: me.id, name: me.name });
  } else if (b.action === "item-add") {
    const text = typeof b.text === "string" ? b.text.trim().slice(0, 300) : "";
    if (!text) bad("Write the to-do first.");
    const [{ n }] = await t<{ n: number }[]>`select coalesce(max(position), -1)::int + 1 as n from va_items where ticket_id = ${k.id}`;
    await t`insert into va_items (ticket_id, text, position) values (${k.id}, ${text}, ${n})`;
  } else if (b.action === "item-toggle" || b.action === "item-del") {
    if (typeof b.itemId !== "string" || !/^[0-9a-f-]{36}$/i.test(b.itemId)) bad("To-do not found.", 404);
    if (b.action === "item-del") await t`delete from va_items where id = ${b.itemId} and ticket_id = ${k.id}`;
    else await t`update va_items set done = ${!!b.done} where id = ${b.itemId} and ticket_id = ${k.id}`;
  } else bad("Unknown action.");
  await t`update va_tickets set updated_at = now() where id = ${k.id}`;
  return json({ ok: true });
});

/** Delete a task or to-do list (automatic tickets close themselves instead). */
export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { me, t, k } = await desk(ctx);
  if (k.kind !== "task" && k.kind !== "todo") bad("Automatic tickets can't be deleted. Mark them as done instead.");
  if (!me.is_admin && k.created_by !== me.id) bad("Only the person who made it, or an admin, can delete this.", 403);
  await t`delete from va_tickets where id = ${k.id}`;
  return json({ ok: true });
});
