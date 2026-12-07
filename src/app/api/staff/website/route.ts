import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { accountListings, cleanSettings, handleProblem, requestsFor, sdb, siteFor } from "@/lib/booking-site";
import { photoUrl, saveTab } from "@/lib/property-profile-server";
import { mainOrigin } from "@/lib/domains";

export const dynamic = "force-dynamic";

const view = async (accountId: string, name: string, req: Request) => {
  const site = await siteFor(accountId, name);
  const origin = mainOrigin() || new URL(req.url).origin;
  const s = await sdb();
  const photos = await s<{ key: string; name: string }[]>`select x.key, x.name from (
      select ph.key, p.name, row_number() over (partition by ph.property_id order by ph.position, ph.created_at) as n
      from property_photos ph join properties p on p.id = ph.property_id where p.account_id = ${accountId}) x where x.n <= 3 limit 36`;
  return { site, url: `${origin}/stay/${site.handle}`, listings: await accountListings(accountId), requests: await requestsFor(accountId),
    photos: photos.map((p) => ({ key: p.key, url: photoUrl(p.key), name: p.name })) };
};

export const GET = handle(async (req: Request) => {
  const me = await requireStaff(true);
  return json(await view(me.account_id, me.account_name, req));
});

/** Change the website: settings, its address, switching it on or off, and which listings are on it. */
export const PUT = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  const site = await siteFor(me.account_id, me.account_name);
  const s = await sdb();
  if (b.settings && typeof b.settings === "object") {
    const settings = cleanSettings(b.settings, site.settings);
    await s`update booking_sites set settings = ${s.json(settings as never)}, updated_at = now() where account_id = ${me.account_id}`;
  }
  if (typeof b.handle === "string" && b.handle !== site.handle) {
    const h = b.handle.trim().toLowerCase();
    const problem = handleProblem(h);
    if (problem) bad(problem);
    if ((await s`select 1 from booking_sites where handle = ${h} and account_id <> ${me.account_id}`).length) bad("That address is already taken. Try another.");
    await s`update booking_sites set handle = ${h}, updated_at = now() where account_id = ${me.account_id}`;
  }
  if (typeof b.enabled === "boolean") await s`update booking_sites set enabled = ${b.enabled}, updated_at = now() where account_id = ${me.account_id}`;
  if (b.listing && typeof b.listing.id === "string") {
    const [p] = await s`select id from properties where id = ${b.listing.id} and account_id = ${me.account_id}`;
    if (!p) bad("That listing doesn't exist.", 404);
    await saveTab(b.listing.id, "site", { enabled: b.listing.on === true });
  }
  return json(await view(me.account_id, me.account_name, req));
});
