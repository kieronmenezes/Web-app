import { handle, json, bad } from "@/lib/http";
import { siteCalendar, siteListing } from "@/lib/booking-site";
import { liveSite } from "@/lib/site-public";

export const dynamic = "force-dynamic";

/** Free nights and prices for one listing on a host's website. */
export const GET = handle(async (req: Request) => {
  const q = new URL(req.url).searchParams;
  const site = await liveSite(q.get("site") ?? "");
  if (!site) bad("This website isn't available.", 404);
  const l = await siteListing(site!.account_id, q.get("listing") ?? "");
  if (!l) bad("This home isn't available to book.", 404);
  return json(await siteCalendar(site!.account_id, l!.listing.id, q.get("from") ?? "", 92));
});
