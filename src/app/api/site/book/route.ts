import { handle, json, bad, str } from "@/lib/http";
import { confirmRequest, newRef, newToken, quote, requestByToken, sdb, siteListing, money } from "@/lib/booking-site";
import { liveSite } from "@/lib/site-public";
import { hostsOf, send } from "@/lib/notifications";

export const dynamic = "force-dynamic";

/** A guest books (instant book) or asks to book a home on a host's website. */
export const POST = handle(async (req: Request) => {
  const b = await req.json().catch(() => ({}));
  if (b.website) bad("Something went wrong. Please try again."); // a hidden field only robots fill in
  const site = await liveSite(String(b.site ?? ""));
  if (!site) bad("This website isn't available.", 404);
  if (site!.preview) bad("This is a preview. Switch your website on to take bookings.");
  const l = await siteListing(site!.account_id, String(b.listing ?? ""));
  if (!l) bad("This home isn't available to book.", 404);
  const name = str(b.name, 120, "Your name");
  const email = str(b.email, 160, "Your email");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) bad("Enter a valid email address.");
  const phone = str(b.phone, 30, "Your phone number");
  const message = str(b.message, 1500, "Message", false);
  if (b.agree !== true) bad("Please agree to the house rules and cancellation policy.");
  const checkIn = String(b.checkIn ?? ""), checkOut = String(b.checkOut ?? ""), guests = Number(b.guests);
  const q = await quote(site!.account_id, l!.listing.id, checkIn, checkOut, guests);
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim().slice(0, 60);
  const s = await sdb();
  const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from site_requests where (ip = ${ip} and ip <> '') and created_at > now() - interval '1 hour'`;
  if (n >= 5) bad("You've sent several bookings in the last hour. Please get in touch with the host directly.", 429);
  const [r] = await s<{ id: string; token: string; ref: string }[]>`insert into site_requests
    (account_id, property_id, ref, token, check_in, check_out, guests, name, email, phone, message, total, currency, lines, ip)
    values (${site!.account_id}, ${l!.listing.id}, ${newRef()}, ${newToken()}, ${checkIn}, ${checkOut}, ${guests}, ${name}, ${email}, ${phone}, ${message},
      ${q.total}, ${q.currency}, ${s.json(q.lines as never)}, ${ip}) returning id, token, ref`;
  const instant = l!.listing.instant;
  if (instant) await confirmRequest(site!.account_id, (await requestByToken(r.token))!);
  const when = `${checkIn} to ${checkOut}, ${guests} ${guests === 1 ? "guest" : "guests"}, ${money(q.total, q.currency)}`;
  await send(site!.account_id, await hostsOf(site!.account_id), {
    kind: "site_booking", url: "/staff/website?tab=bookings", dedupe: `site:${r.id}`,
    title: instant ? `New website booking: ${l!.listing.name}` : `Booking request: ${l!.listing.name}`,
    body: `${name}, ${when}.${instant ? " It's in your calendar." : " Accept or decline it in Booking website."}`,
  }).catch(() => undefined);
  return json({ token: r.token, ref: r.ref, status: instant ? "confirmed" : "request" }, 201);
});
