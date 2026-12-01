import { db } from "@/lib/db";
import { handle, bad } from "@/lib/http";
import { channelDb, dedupe, platform } from "@/lib/channels";
import { buildIcal, addDays } from "@/lib/ical";

export const dynamic = "force-dynamic";

/**
 * The calendar a booking platform imports to block dates: every booking and block for this listing
 * EXCEPT the ones that came from that same platform (it already has those).
 * The token in the link is the only key, so it's long and random.
 */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ token: string; channel: string }> }) => {
  const { token, channel: raw } = await ctx.params;
  const channel = raw.replace(/\.ics$/i, "");
  if (!platform(channel) || !/^[A-Za-z0-9_-]{20,40}$/.test(token)) bad("Calendar not found.", 404);
  const s = await db();
  const [p] = await s<{ id: string; name: string; account_id: string }[]>`select id, name, account_id from properties where feed_token = ${token}`;
  if (!p) bad("Calendar not found.", 404);
  const t = await channelDb(p.account_id);
  const today = new Date().toISOString().slice(0, 10);
  const rows = dedupe(await t<{ id: string; property_id: string; channel: string; source: string; check_in: string; check_out: string }[]>`
    select id, property_id, channel, source, to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out
    from bookings where property_id = ${p.id} and check_out >= ${addDays(today, -7)} and channel <> ${channel}
      and kind <> 'echo'`); // our own blocks coming back from another platform aren't passed on again
  // Remember what this platform was sent, so when it sends these dates back we know they're ours.
  for (const r of rows) await t`insert into export_log (property_id, channel, check_in, check_out) values (${p.id}, ${channel}, ${r.check_in}, ${r.check_out})
    on conflict (property_id, channel, check_in, check_out) do update set last_served_at = now()`;
  const ics = buildIcal(`TrustiHost · ${p.name}`, rows.map((r) => ({ uid: r.id, start: r.check_in, end: r.check_out, summary: "Not available (TrustiHost)" })));
  return new Response(ics, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
});
