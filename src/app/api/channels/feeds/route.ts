import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { accountProperties, channelDb, checkFeedUrl, platform, syncFeed } from "@/lib/channels";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Connect a booking platform's calendar link to a listing, and read it straight away. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const body = await req.json().catch(() => ({}));
  const propertyId = str(body.propertyId, 40, "Listing");
  const channel = str(body.channel, 20, "Platform");
  if (!platform(channel)) bad("Choose a booking platform.");
  const props = await accountProperties(me.account_id);
  if (!props.some((p) => p.id === propertyId)) bad("Choose one of your listings.", 404);
  const url = await checkFeedUrl(str(body.url, 2000, "Calendar link"));
  if (/\/api\/ical\//.test(url)) bad("That's a TrustiHost link. Paste it into the booking site instead, and paste the booking site's own link here.");
  const t = await channelDb(me.account_id);
  const [dupe] = await t`select 1 from calendar_feeds where property_id = ${propertyId} and url = ${url}`;
  if (dupe) bad("That calendar link is already connected to this listing.", 409);
  const [f] = await t<{ id: string }[]>`insert into calendar_feeds (property_id, channel, url) values (${propertyId}, ${channel}, ${url}) returning id`;
  await syncFeed(me.account_id, f.id);
  const [after] = await t<{ last_status: string; last_error: string | null; event_count: number }[]>`select last_status, last_error, event_count from calendar_feeds where id = ${f.id}`;
  return json({ id: f.id, ...after }, 201);
});
