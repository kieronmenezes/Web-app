import { db } from "@/lib/db";
import { after } from "next/server";
import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { accountProperties } from "@/lib/channels";
import { inboxDb, isSite, requireInbox, siteCounts, SITE_SQL, syncInbox, threadsWithDrafts, draftsOn, autoSettings, AUTO_DEFAULT, checkinSettings, CHECKIN_DEFAULT, CHECKIN_TIMES, autoArchiveOn, ARCHIVED_SQL, SUPPORT_SQL } from "@/lib/inbox";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The Unified Inbox: conversations, newest first. Pulls fresh activity from Repull in the background
 * when the last pull is more than a minute old, so the list is instant and then catches up.
 *   ?filter=all | unread | stays (arriving or staying now) | archived    ?q= guest, property or message text
 *   ?site=airbnb | booking | vrbo | direct | other (any other booking site)
 */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff();
  await requireInbox(me.account_id);
  const t = await inboxDb(me.account_id);
  const [sync] = await t<{ synced_at: Date | null; error: string | null }[]>`select synced_at, error from inbox_sync where source = 'repull'`;
  let hook: { at: Date | null } | undefined;
  try {
    const main = await db();
    const r = await main<{ at: Date | null }[]>`select repull_hook_at as at from accounts where id = ${me.account_id}`;
    hook = r[0];
  } catch { /* optional */ }
  const age = sync?.synced_at ? Date.now() - new Date(sync.synced_at).getTime() : Infinity;
  if (age > 60_000) after(() => syncInbox(me.account_id, sync?.synced_at ? 1 : 3).catch((e) => console.error("inbox sync failed", e)));

  const q = new URL(req.url).searchParams;
  const filter = q.get("filter") || "all";
  const siteQ = q.get("site");
  const site = isSite(siteQ) ? siteQ : null;
  const term = (q.get("q") || "").trim().toLowerCase().slice(0, 80);
  const like = "%" + term.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
  const props = await accountProperties(me.account_id);
  const names = new Map(props.map((p) => [p.id, p.name]));
  const matchingProps = term ? props.filter((p) => p.name.toLowerCase().includes(term)).map((p) => p.id) : [];
  const autoArchive = await autoArchiveOn(me.account_id);
  const arch = t.unsafe(ARCHIVED_SQL(autoArchive));
  const sup = t.unsafe(SUPPORT_SQL);
  const drafts = await threadsWithDrafts(me.account_id).catch(() => new Set<string>());
  const rows = await t<Record<string, unknown>[]>`
    select id, coalesce(nullif(trim(guest_name), ''), 'Guest') as guest_name, guest_picture, channel, property_id, to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out,
      reservation_status, guests, last_message_at, last_preview, last_incoming, ${arch} as archived,
      (last_incoming and (seen_at is null or seen_at < last_message_at)) as unread
    from inbox_threads
    where source = 'repull' and ${filter === "support" ? t`${sup}` : filter === "archived" ? t`${arch} and not ${sup}` : term ? t`true` : t`not ${arch} and not ${sup}`}
      and ${filter === "unread" ? t`last_incoming and (seen_at is null or seen_at < last_message_at)` : t`true`}
      and ${filter === "drafts" ? t`id = any(${[...drafts]}::uuid[])` : t`true`}
      and ${filter === "stays" ? t`check_out >= current_date and check_in <= current_date + 7` : t`true`}
      and ${term ? t`(lower(guest_name) like ${like} or property_id = any(${matchingProps}) or exists (select 1 from inbox_messages m where m.thread_id = inbox_threads.id and lower(m.body) like ${like}))` : t`true`}
      and ${site ? t`${t.unsafe(SITE_SQL)} = ${site}` : t`true`}
      and last_message_at is not null
    order by last_message_at desc limit 200`;
  const sites = await siteCounts(me.account_id);
  const [{ n: support }] = await t<{ n: number }[]>`select count(*)::int as n from inbox_threads where source = 'repull' and last_message_at is not null and ${sup}`;
  const unread = site ? sites[site].unread : Object.values(sites).reduce((n, x) => n + x.unread, 0);
  return json({
    threads: rows.map((r) => ({ ...r, has_draft: drafts.has(r.id as string), property: r.property_id ? names.get(r.property_id as string) ?? null : null })),
    unread, sites, support, drafts: drafts.size, aiDrafts: await draftsOn(me.account_id), autoArchive,
    autoReply: await autoSettings(me.account_id).then((a) => ({ on: a.on, text: a.text, standard: AUTO_DEFAULT })),
    checkin: await checkinSettings(me.account_id).then((c) => ({ on: c.on, text: c.text, at: c.at, standard: CHECKIN_DEFAULT, times: CHECKIN_TIMES })),
    sync: { hookAt: hook?.at ?? null, at: sync?.synced_at ?? null, error: sync?.error ?? null, running: age > 60_000 },
  });
});
