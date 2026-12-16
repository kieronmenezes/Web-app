import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { send } from "@/lib/notifications";
import { KINDS, PRIORITIES, REPLY_MINUTES, note, requireVa, syncVa, team, vaDb } from "@/lib/va";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const desk = async () => {
  const me = await requireStaff();
  if (me.cleaning_only || me.maintenance_only) bad("VA Desk isn't part of your login.", 403);
  await requireVa(me.account_id);
  return me;
};

/** Every open ticket, plus those closed in the last 14 days. */
export const GET = handle(async () => {
  const me = await desk();
  await syncVa(me.account_id).catch((e) => console.error("VA sync failed", e));
  const t = await vaDb(me.account_id);
  const tickets = await t`
    select k.id, k.ref::int as ref, k.kind, k.title, k.body, k.status, k.priority, k.assignee, k.created_by, k.property_id, k.thread_id,
      k.due_at, k.waiting_since, k.done_at, k.done_note, k.created_at, k.updated_at,
      (select count(*)::int from va_items i where i.ticket_id = k.id) as items,
      (select count(*)::int from va_items i where i.ticket_id = k.id and i.done) as items_done
    from va_tickets k
    where k.account_id = ${me.account_id} and (k.status <> 'done' or k.done_at > now() - interval '14 days')
    order by k.updated_at desc limit 500`;
  return json({ tickets, team: await team(me.account_id), me: { id: me.id, admin: !!me.is_admin }, replyMinutes: REPLY_MINUTES });
});

/** New task or to-do list, written by hand. */
export const POST = handle(async (req: Request) => {
  const me = await desk();
  const b = await req.json().catch(() => ({}));
  const kind = b.kind === "todo" ? "todo" : "task";
  if (!(KINDS as readonly string[]).includes(kind)) bad("Unknown type.");
  const title = typeof b.title === "string" ? b.title.trim().slice(0, 200) : "";
  if (!title) bad("Give the ticket a title.");
  const body = typeof b.body === "string" ? b.body.slice(0, 8000) : "";
  const priority = (PRIORITIES as readonly string[]).includes(b.priority) ? b.priority : "normal";
  const people = await team(me.account_id);
  const assignee = typeof b.assignee === "string" && people.some((p) => p.id === b.assignee) ? b.assignee : null;
  const due = typeof b.due_at === "string" && !Number.isNaN(Date.parse(b.due_at)) ? new Date(b.due_at) : null;
  const items: string[] = Array.isArray(b.items) ? b.items.filter((x: unknown): x is string => typeof x === "string" && !!x.trim()).map((x: string) => x.trim().slice(0, 300)).slice(0, 100) : [];
  const t = await vaDb(me.account_id);
  const [k] = await t<{ id: string; ref: number }[]>`insert into va_tickets (account_id, kind, title, body, priority, assignee, created_by, due_at)
    values (${me.account_id}, ${kind}, ${title}, ${body}, ${priority}, ${assignee}, ${me.id}, ${due}) returning id, ref::int as ref`;
  for (const [i, text] of items.entries()) await t`insert into va_items (ticket_id, text, position) values (${k.id}, ${text}, ${i})`;
  await note(t, k.id, `${me.name} created this ${kind === "todo" ? "to-do list" : "task"}${assignee ? ` for ${people.find((p) => p.id === assignee)?.name}` : ""}.`, null, true);
  if (assignee && assignee !== me.id) await send(me.account_id, [assignee], { kind: "va_ticket", title: `VA-${k.ref}: ${title}`, body: `${me.name} gave you a ${kind === "todo" ? "to-do list" : "task"}.`, url: `/va?t=${k.id}`, dedupe: `va:${k.id}:${assignee}` }).catch(() => {});
  return json({ id: k.id });
});
