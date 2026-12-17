import { requireStaff } from "@/lib/auth";
import { markRead } from "@/lib/notifications";
import { handle, json } from "@/lib/http";
import { after } from "next/server";
import { accountProperties, channelDb, dedupe, feedToken, findConflicts, syncAccountFeeds, PLATFORMS } from "@/lib/channels";
import { addDays } from "@/lib/ical";
import { siteOrigin } from "@/lib/domains";
import { getAccount } from "@/lib/billing";
import { repullConfigured } from "@/lib/repull";
import { coverKeys, nightlyRates, photoUrl } from "@/lib/property-profile-server";
import { dynamicPrices } from "@/lib/pricing";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Everything the Channel Manager shows: listings, their connections, export links and bookings for a date range. */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff();
  // Looking at the bookings calendar clears new/cancelled booking notifications.
  await markRead(me.links?.length ? me.links : [me.id], { urlPrefix: "/channels" }).catch(() => {});
  const q = new URL(req.url).searchParams;
  const from = /^\d{4}-\d{2}-\d{2}$/.test(q.get("from") || "") ? q.get("from")! : new Date().toISOString().slice(0, 10);
  const days = Math.min(300, Math.max(7, Number(q.get("days")) || 31)); // the calendar loads more as you scroll
  const to = addDays(from, days);
  // Listings switched off or removed in Repull don't show on the Calendar (their data is kept for if they come back).
  const props = (await accountProperties(me.account_id)).filter((p) => !p.repull_off);
  const ids = props.map((p) => p.id);
  const t = await channelDb(me.account_id);
  const feeds = ids.length ? await t<{ id: string; property_id: string; channel: string; url: string; last_synced_at: Date | null; last_status: string | null; last_error: string | null; event_count: number }[]>`
    select id, property_id, channel, url, last_synced_at, last_status, last_error, event_count from calendar_feeds where property_id = any(${ids}) order by created_at` : [];
  const raw = ids.length ? await t<{ id: string; property_id: string; channel: string; source: string; check_in: string; check_out: string; kind: string; guest_name: string | null; guests: number | null; total: string | null; currency: string | null; monthly: string | null; note: string | null; site_block: boolean }[]>`
    select id, property_id, channel, source, to_char(check_in, 'YYYY-MM-DD') as check_in, to_char(check_out, 'YYYY-MM-DD') as check_out, kind, guest_name, guests, total, currency, monthly, note,
      (source = 'repull' and coalesce(external_id, '') like 'cal:%') as site_block
    from bookings where property_id = any(${ids}) and kind <> 'echo' and check_out > ${addDays(from, -1)} and check_in < ${to} order by check_in` : [];
  const bookings = dedupe(raw);
  const clash = findConflicts(bookings);
  const account = await getAccount(me.account_id);
  const origin = siteOrigin(account?.subdomain ?? null) || new URL(req.url).origin;
  const upcoming = ids.length ? (await t<{ n: number }[]>`select count(*)::int as n from bookings where property_id = any(${ids}) and kind = 'booking' and check_in >= current_date`)[0].n : 0;
  // keep calendars fresh: re-read stale links in the background
  if (feeds.some((f) => !f.last_synced_at || Date.now() - new Date(f.last_synced_at).getTime() > 30 * 60 * 1000)) after(() => syncAccountFeeds(me.account_id).then(() => undefined));
  const s = await (await import("@/lib/db")).db();
  const tagRows = ids.length ? await s<{ id: string; tags: string[] }[]>`select id, tags from properties where id = any(${ids})` : [];
  const tagsOf = new Map(tagRows.map((r) => [r.id, r.tags ?? []]));
  const covers = await coverKeys(ids).catch(() => new Map<string, string>());
  const rates = await nightlyRates(ids, from, to).catch(() => ({}));
  // Dynamic Pricing on (and sending prices): its price is what the booking sites show, so the calendar shows it too.
  const dyn = await dynamicPrices(me.account_id, ids, from, to).catch(() => ({} as Record<string, Record<string, number>>));
  const dynamic = Object.keys(dyn);
  const properties = await Promise.all(props.map(async (p) => {
    const token = await feedToken(p.id);
    return {
      id: p.id, name: p.name, city: p.city, active: p.active, tags: tagsOf.get(p.id) ?? [], fromRepull: !!p.repull_id, cover: covers.has(p.id) ? photoUrl(covers.get(p.id)!) : null,
      exportLinks: PLATFORMS.map((pl) => ({ channel: pl.key, url: `${origin}/api/ical/${token}/${pl.key}.ics` })),
      feeds: feeds.filter((f) => f.property_id === p.id).map((f) => ({ ...f, url: f.url.replace(/([?&](?:t|s|token|key)=)[^&]+/gi, "$1…") })),
    };
  }));
  return json({
    from, days, properties, rates, dynamic, dynamicPrices: dyn,
    bookings: bookings.map((b) => ({ ...b, conflict: clash.has(b.id) })),
    stats: { listings: props.length, connections: feeds.length, sites: repullConfigured(account), upcoming, conflicts: clash.size, failing: feeds.filter((f) => f.last_status === "error").length },
  });
});
