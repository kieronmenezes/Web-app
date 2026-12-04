import { requireStaff } from "@/lib/auth";
import { handle, json, str } from "@/lib/http";
import { accountProperties } from "@/lib/channels";
import { requireWhatsApp, sendTemplate, waDb, windowOpen } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

/** WhatsApp conversations, newest first.  ?filter=all | unread | archived   ?q= name, number, home or message text */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff();
  const { creds } = await requireWhatsApp(me.account_id);
  const t = await waDb(me.account_id);
  const q = new URL(req.url).searchParams;
  const filter = q.get("filter") || "all";
  const term = (q.get("q") || "").trim().toLowerCase().slice(0, 80);
  const like = "%" + term.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
  const props = await accountProperties(me.account_id);
  const names = new Map(props.map((p) => [p.id, p.name]));
  const matchingProps = term ? props.filter((p) => p.name.toLowerCase().includes(term)).map((p) => p.id) : [];
  const rows = await t<{ id: string; phone: string; name: string; property_id: string | null; last_message_at: Date; last_preview: string | null; last_incoming: boolean | null; last_inbound_at: Date | null; archived: boolean; unread: boolean }[]>`
    select id, phone, name, property_id::text, last_message_at, last_preview, last_incoming, last_inbound_at, archived,
      coalesce(last_incoming and (seen_at is null or seen_at < last_message_at), false) as unread
    from wa_threads
    where ${filter === "archived" ? t`archived` : t`not archived`}
      and ${filter === "unread" ? t`last_incoming and (seen_at is null or seen_at < last_message_at)` : t`true`}
      and ${term ? t`(lower(name) like ${like} or phone like ${like} or property_id = any(${matchingProps}) or exists (select 1 from wa_messages m where m.thread_id = wa_threads.id and lower(m.body) like ${like}))` : t`true`}
      and last_message_at is not null
    order by last_message_at desc limit 200`;
  const [{ unread }] = await t<{ unread: number }[]>`select count(*)::int as unread from wa_threads where not archived and last_incoming and (seen_at is null or seen_at < last_message_at)`;
  return json({
    number: creds.number,
    threads: rows.map(({ last_inbound_at, ...r }) => ({ ...r, property: r.property_id ? names.get(r.property_id) ?? null : null, open: windowOpen(last_inbound_at) })),
    unread,
  });
});

/** Starts a new WhatsApp conversation. WhatsApp requires an approved template for the first message. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff();
  const b = await req.json().catch(() => ({}));
  const id = await sendTemplate(me.account_id, { phone: str(b.phone, 30, "Mobile number"), name: typeof b.name === "string" ? b.name : "" },
    str(b.template, 64, "Template"), b.vars && typeof b.vars === "object" ? b.vars : {}, me.name);
  return json({ id }, 201);
});
