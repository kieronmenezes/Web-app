import { handle, json, bad, str } from "@/lib/http";
import { confirmRequest, newRef, newToken, quote, requestByToken, sdb, siteListing, money } from "@/lib/booking-site";
import { liveSite } from "@/lib/site-public";
import { hostsOf, send } from "@/lib/notifications";
import { knownGuest } from "@/lib/crm";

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
  const inquiry = b.kind === "inquiry";
  if (inquiry && !message) bad("Write your question for the host.");
  if (!inquiry && b.agree !== true) bad("Please agree to the house rules and cancellation policy.");
  const checkIn = String(b.checkIn ?? ""), checkOut = String(b.checkOut ?? ""), guests = Math.max(1, Math.min(50, Math.round(Number(b.guests) || 1)));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(checkIn) || !/^\d{4}-\d{2}-\d{2}$/.test(checkOut) || checkOut <= checkIn) bad("Choose your check-in and check-out dates.");
  // An inquiry can be about dates that can't be booked as they are (e.g. a shorter stay); a booking must fit the rules.
  const q = inquiry
    ? await quote(site!.account_id, l!.listing.id, checkIn, checkOut, guests).catch(() => ({ total: null, currency: l!.listing.currency, lines: [] as { label: string; amount: number }[] }))
    : await quote(site!.account_id, l!.listing.id, checkIn, checkOut, guests);
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim().slice(0, 60);
  const s = await sdb();
  const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from site_requests where (ip = ${ip} and ip <> '') and created_at > now() - interval '1 hour'`;
  if (n >= 5) bad("You've sent several bookings in the last hour. Please get in touch with the host directly.", 429);
  const [r] = await s<{ id: string; token: string; ref: string }[]>`insert into site_requests
    (account_id, property_id, ref, token, status, check_in, check_out, guests, name, email, phone, message, total, currency, lines, ip)
    values (${site!.account_id}, ${l!.listing.id}, ${newRef()}, ${newToken()}, ${inquiry ? "inquiry" : "request"}, ${checkIn}, ${checkOut}, ${guests}, ${name}, ${email}, ${phone}, ${message},
      ${q.total}, ${q.currency}, ${s.json(q.lines as never)}, ${ip}) returning id, token, ref`;
  // Someone marked "Do not rebook" in the guest list never gets an instant booking: it waits for the host to decide.
  const known = await knownGuest(site!.account_id, email, phone).catch(() => null);
  const instant = !inquiry && l!.listing.instant && !known?.blocked;
  if (instant) await confirmRequest(site!.account_id, (await requestByToken(r.token))!);
  const flag = known?.blocked ? ` Marked "Do not rebook" in your guests${known.blocked_reason ? `: ${known.blocked_reason}` : ""}.`
    : known?.stays ? ` Returning guest (${known.stays} earlier ${known.stays === 1 ? "booking" : "bookings"} with you).` : "";
  const when = `${checkIn} to ${checkOut}, ${guests} ${guests === 1 ? "guest" : "guests"}${q.total !== null ? `, ${money(q.total, q.currency)}` : ""}`;
  await send(site!.account_id, await hostsOf(site!.account_id), {
    kind: "site_booking", url: "/staff/website?tab=bookings", dedupe: `site:${r.id}`,
    title: inquiry ? `Website inquiry: ${l!.listing.name}` : instant ? `New website booking: ${l!.listing.name}` : `Booking request: ${l!.listing.name}`,
    body: `${name}, ${when}.${inquiry ? ` "${message.slice(0, 120)}"` : instant ? " It's in your calendar." : " Accept or decline it in Booking website."}${flag}`,
  }).catch(() => undefined);
  return json({ token: r.token, ref: r.ref, status: inquiry ? "inquiry" : instant ? "confirmed" : "request" }, 201);
});
