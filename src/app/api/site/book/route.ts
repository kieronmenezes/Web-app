import { handle, json, bad, str } from "@/lib/http";
import { confirmRequest, newRef, newToken, quote, requestByToken, sdb, siteListing, money, type GuestDetails } from "@/lib/booking-site";
import { agreementFor, cardOpen, emailGuest } from "@/lib/site-booking";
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
  // Guest details for a booking (not needed for a question).
  const dt = (b.details && typeof b.details === "object" ? b.details : {}) as Record<string, unknown>;
  const field = (k: string, max: number) => (typeof dt[k] === "string" ? (dt[k] as string).trim().slice(0, max) : "");
  const details: GuestDetails = inquiry ? {} : {
    address: field("address", 200), city: field("city", 80), postcode: field("postcode", 20), country: field("country", 60),
    arrival: field("arrival", 30), reason: field("reason", 60), others: field("others", 600),
  };
  if (!inquiry && (!details.address || !details.city || !details.postcode || !details.country)) bad("Enter your home address.");
  // The rental agreement: filled in on the server (never trusted from the browser) and signed by the guest.
  const ref = newRef();
  const signing = !inquiry && site!.settings.sign === "on";
  let agreement: string | null = null, signedName: string | null = null, signature: string | null = null;
  if (signing) {
    const typed: string = str(b.signedName, 120, "Your signature name");
    signedName = typed;
    if (typed.trim().toLowerCase().replace(/\s+/g, " ") !== name.trim().toLowerCase().replace(/\s+/g, " ")) bad("Type your full name exactly as above to sign the rental agreement.");
    signature = typeof b.signature === "string" && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(b.signature) && b.signature.length < 400_000 ? b.signature : null;
    if (!signature) bad("Draw your signature in the box to sign the rental agreement.");
    if (b.agreeAgreement !== true) bad("Tick the box to confirm you've read and agree to the rental agreement.");
  }
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim().slice(0, 60);
  const s = await sdb();
  const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from site_requests where (ip = ${ip} and ip <> '') and created_at > now() - interval '1 hour'`;
  if (n >= 5) bad("You've sent several bookings in the last hour. Please get in touch with the host directly.", 429);
  const [r] = await s<{ id: string; token: string; ref: string }[]>`insert into site_requests
    (account_id, property_id, ref, token, status, check_in, check_out, guests, name, email, phone, message, total, currency, lines, ip)
    values (${site!.account_id}, ${l!.listing.id}, ${ref}, ${newToken()}, ${inquiry ? "inquiry" : "request"}, ${checkIn}, ${checkOut}, ${guests}, ${name}, ${email}, ${phone}, ${message},
      ${q.total}, ${q.currency}, ${s.json(q.lines as never)}, ${ip}) returning id, token, ref`;
  if (!inquiry) {
    if (signing) agreement = await agreementFor(site!.account_id, site!.settings, l!.listing.slug, {
      ref, name, email, phone, address: [details.address, details.city, details.postcode, details.country].filter(Boolean).join(", "),
      check_in: checkIn, check_out: checkOut, guests, total: q.total, currency: q.currency,
    });
    await s`update site_requests set details = ${s.json(details as never)}, agreement = ${agreement}, signed_name = ${signedName}, signature = ${signature},
      signed_at = ${signing ? new Date() : null}, signed_ip = ${signing ? ip : null} where id = ${r.id}`;
  }
  // Someone marked "Do not rebook" in the guest list never gets an instant booking: it waits for the host to decide.
  const known = await knownGuest(site!.account_id, email, phone).catch(() => null);
  const instant = !inquiry && l!.listing.instant && !known?.blocked;
  if (instant) {
    await confirmRequest(site!.account_id, (await requestByToken(r.token))!);
    await emailGuest(site!.account_id, (await requestByToken(r.token))!, "confirmed").catch((e) => console.error("guest email", e));
  }
  const flag = known?.blocked ? ` Marked "Do not rebook" in your guests${known.blocked_reason ? `: ${known.blocked_reason}` : ""}.`
    : known?.stays ? ` Returning guest (${known.stays} earlier ${known.stays === 1 ? "booking" : "bookings"} with you).` : "";
  const when = `${checkIn} to ${checkOut}, ${guests} ${guests === 1 ? "guest" : "guests"}${q.total !== null ? `, ${money(q.total, q.currency)}` : ""}`;
  await send(site!.account_id, await hostsOf(site!.account_id), {
    kind: "site_booking", url: "/staff/website?tab=bookings", dedupe: `site:${r.id}`,
    title: inquiry ? `Website inquiry: ${l!.listing.name}` : instant ? `New website booking: ${l!.listing.name}` : `Booking request: ${l!.listing.name}`,
    body: `${name}, ${when}.${inquiry ? ` "${message.slice(0, 120)}"` : instant ? " It's in your calendar." : " Accept or decline it in Booking website."}${flag}`,
  }).catch(() => undefined);
  const fresh = instant ? await requestByToken(r.token) : null;
  const pay = !!fresh && await cardOpen(site!.account_id, site!.settings, fresh);
  return json({ token: r.token, ref: r.ref, status: inquiry ? "inquiry" : instant ? "confirmed" : "request", pay }, 201);
});
