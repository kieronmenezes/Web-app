import { requireStaff } from "@/lib/auth";
import { markRead } from "@/lib/notifications";
import { handle, json, bad } from "@/lib/http";
import { db } from "@/lib/db";
import { currentDraft, draftsOn, guestLanguage, inboxDb, offerCurrency, requireInbox, syncThreadMessages, translateThread, autoArchiveOn, ARCHIVED_SQL, SUPPORT_SQL } from "@/lib/inbox";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const UUID = /^[0-9a-f-]{36}$/i;

/** One conversation with its messages. Marks it read, and pulls any newer messages from Repull first. */
export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  await requireInbox(me.account_id);
  const { id } = await ctx.params;
  if (!UUID.test(id)) bad("Conversation not found.", 404);
  const t = await inboxDb(me.account_id);
  const [th] = await t<{ messages_synced_at: Date | null }[]>`select messages_synced_at from inbox_threads where id = ${id} and source = 'repull'`;
  if (!th) bad("Conversation not found.", 404);
  const fresh = new URL(req.url).searchParams.get("fresh") === "1";
  if (fresh || !th.messages_synced_at || Date.now() - new Date(th.messages_synced_at).getTime() > 20_000) {
    try { await syncThreadMessages(me.account_id, id); } catch (e) { console.error("thread sync failed", e); }
  }
  // The same guest at the same listing can have two conversations (a request that expired, then a booking): Airbnb may keep
  // sending their messages to either. Both are read and shown together.
  const siblings = await t<{ id: string; messages_synced_at: Date | null }[]>`
    select b.id, b.messages_synced_at from inbox_threads a join inbox_threads b on b.id <> a.id and b.source = 'repull' and b.property_id = a.property_id
      and nullif(lower(trim(b.guest_name)), '') = lower(trim(a.guest_name)) and b.last_message_at > now() - interval '120 days'
    where a.id = ${id} and a.property_id is not null limit 3`;
  for (const sb of siblings) if (fresh || !sb.messages_synced_at || Date.now() - new Date(sb.messages_synced_at).getTime() > 20_000) {
    try { await syncThreadMessages(me.account_id, sb.id); } catch (e) { console.error("linked thread sync failed", e); }
  }
  await t`update inbox_threads set seen_at = now() where id = ${id}`;
  // Opening the conversation clears its notifications.
  await markRead(me.links?.length ? me.links : [me.id], { urlPrefix: `/inbox?c=${id}` }).catch(() => {});
  const autoArchive = await autoArchiveOn(me.account_id);
  const [thread] = await t<Record<string, unknown>[]>`
    select id, external_id, coalesce(nullif(trim(guest_name), ''), 'Guest') as guest_name, guest_email, guest_phone, guest_picture, channel, property_id, reservation_ref,
      to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out, reservation_status, guests, ${t.unsafe(ARCHIVED_SQL(autoArchive))} as archived, ${t.unsafe(SUPPORT_SQL)} as support, messages_synced_at, offer
    from inbox_threads where id = ${id}`;
  // Guest messages in another language get an English translation (waits a few seconds at most; the rest come on the next look).
  await Promise.race([translateThread(me.account_id, id).catch((e) => console.error("inbox translate failed", e)), new Promise((r) => setTimeout(r, 8000))]);
  // `auto`: TrustiHost's automatic reply (instant first reply / check-in message), so the page knows the guest is still waiting for a person.
  const messages = await t`select m.id, m.incoming, m.body, m.sent_at, m.comm_type, m.status, m.sender, m.attachments, m.body_en, m.lang,
    exists (select 1 from inbox_auto x where x.thread_id = m.thread_id and x.ext = m.external_id) as auto
    from inbox_messages m where m.thread_id = any(${[id, ...siblings.map((x) => x.id)]}::uuid[]) order by m.sent_at, m.external_id`;
  const guestLang = await guestLanguage(me.account_id, id);
  const s = await db();
  const [prop] = thread.property_id ? await s<{ name: string; city: string; slug: string; code: string | null }[]>`select name, city, slug, code from properties where id = ${thread.property_id as string}` : [];
  // Open maintenance reports from this property, so the team sees what the guest might be asking about.
  const issues = thread.property_id ? await t<{ id: string; ref: number; title: string; status: string }[]>`
    select id, ref, title, status from issues where property_id = ${thread.property_id as string} and status not in ('fixed', 'resolved') order by created_at desc limit 5` : [];
  // The currency guests pay in on this listing, for the special-offer form.
  const currency = await offerCurrency(t, (thread.property_id as string | null) ?? null, (thread.channel as string | null) ?? null);
  // An AI reply draft the host asked for and hasn't sent yet. Opening a conversation never starts one: that only
  // happens when the host taps "✨ AI reply", so AI credit isn't spent on messages nobody needs a draft for.
  const aiOn = await draftsOn(me.account_id);
  const draft = aiOn ? await currentDraft(me.account_id, id) : null;
  return json({ thread, messages, property: prop ?? null, issues, currency, guestLang, draft, aiDrafts: aiOn, autoArchive });
});

/** Archive or unarchive a conversation (in TrustiHost only), or mark it unread. */
export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  await requireInbox(me.account_id);
  const { id } = await ctx.params;
  if (!UUID.test(id)) bad("Conversation not found.", 404);
  const body = await req.json().catch(() => ({}));
  const t = await inboxDb(me.account_id);
  // Archiving by hand also clears "the guest wrote again"; moving back to the inbox sets it, so declined / cancelled ones can be kept there too.
  if (typeof body.archived === "boolean") await t`update inbox_threads set archived = ${body.archived}, reopened = ${!body.archived}, keep_open = ${!body.archived} where id = ${id}`;
  if (body.unread === true) await t`update inbox_threads set seen_at = null where id = ${id}`;
  // The host's say on whether this is a chat with Airbnb's own team (moves it between the inbox and the Airbnb support list).
  if (typeof body.support === "boolean") await t`update inbox_threads set support_manual = ${body.support} where id = ${id}`;
  return json({ ok: true });
});
