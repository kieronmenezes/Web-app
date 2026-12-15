import { after } from "next/server";
import { requireStaff } from "@/lib/auth";
import { markRead } from "@/lib/notifications";
import { handle, json, bad } from "@/lib/http";
import { db } from "@/lib/db";
import { currentDraft, draftsOn, guestLanguage, inboxDb, makeDraft, offerCurrency, requireInbox, syncThreadMessages, translateThread, autoArchiveOn, ARCHIVED_SQL } from "@/lib/inbox";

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
  await t`update inbox_threads set seen_at = now() where id = ${id}`;
  // Opening the conversation clears its notifications.
  await markRead(me.links?.length ? me.links : [me.id], { urlPrefix: `/inbox?c=${id}` }).catch(() => {});
  const autoArchive = await autoArchiveOn(me.account_id);
  const [thread] = await t<Record<string, unknown>[]>`
    select id, external_id, coalesce(nullif(trim(guest_name), ''), 'Guest') as guest_name, guest_email, guest_phone, guest_picture, channel, property_id, reservation_ref,
      to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out, reservation_status, guests, ${t.unsafe(ARCHIVED_SQL(autoArchive))} as archived, messages_synced_at, offer
    from inbox_threads where id = ${id}`;
  // Guest messages in another language get an English translation (waits a few seconds at most; the rest come on the next look).
  await Promise.race([translateThread(me.account_id, id).catch((e) => console.error("inbox translate failed", e)), new Promise((r) => setTimeout(r, 8000))]);
  const messages = await t`select id, incoming, body, sent_at, comm_type, status, sender, attachments, body_en, lang from inbox_messages where thread_id = ${id} order by sent_at, external_id`;
  const guestLang = await guestLanguage(me.account_id, id);
  const s = await db();
  const [prop] = thread.property_id ? await s<{ name: string; city: string; slug: string; code: string | null }[]>`select name, city, slug, code from properties where id = ${thread.property_id as string}` : [];
  // Open maintenance reports from this property, so the team sees what the guest might be asking about.
  const issues = thread.property_id ? await t<{ id: string; ref: number; title: string; status: string }[]>`
    select id, ref, title, status from issues where property_id = ${thread.property_id as string} and status not in ('fixed', 'resolved') order by created_at desc limit 5` : [];
  // The currency guests pay in on this listing, for the special-offer form.
  const currency = await offerCurrency(t, (thread.property_id as string | null) ?? null, (thread.channel as string | null) ?? null);
  // The AI reply draft waiting for approval. If the guest's latest message has none yet, start one in the background.
  const aiOn = await draftsOn(me.account_id);
  let draft = aiOn ? await currentDraft(me.account_id, id) : null;
  const last = messages[messages.length - 1] as { incoming?: boolean } | undefined;
  if (aiOn && !draft && last?.incoming) {
    const [done] = await t`select 1 from inbox_drafts where thread_id = ${id} and for_message = ${(last as { id: string }).id}`;
    if (!done) { after(() => makeDraft(me.account_id, id).catch((e) => console.error("AI draft failed", e))); draft = { id: "", status: "working", body: "", needs_host: false, missing: [], warnings: [], created_at: new Date().toISOString() }; }
  }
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
  if (typeof body.archived === "boolean") await t`update inbox_threads set archived = ${body.archived}, reopened = ${!body.archived} where id = ${id}`;
  if (body.unread === true) await t`update inbox_threads set seen_at = null where id = ${id}`;
  return json({ ok: true });
});
