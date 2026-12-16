import { handle, json, bad } from "@/lib/http";
import { quote, siteListing } from "@/lib/booking-site";
import { liveSite } from "@/lib/site-public";
import { agreementFor } from "@/lib/site-booking";

export const dynamic = "force-dynamic";

/** The rental agreement for the dates and details the guest has entered, for them to read before signing. */
export const POST = handle(async (req: Request) => {
  const b = await req.json().catch(() => ({}));
  const site = await liveSite(String(b.site ?? ""));
  if (!site) bad("This website isn't available.", 404);
  if (site!.settings.sign !== "on") return json({ text: "", required: false });
  const l = await siteListing(site!.account_id, String(b.listing ?? ""));
  if (!l) bad("This home isn't available to book.", 404);
  const checkIn = String(b.checkIn ?? ""), checkOut = String(b.checkOut ?? ""), guests = Math.max(1, Math.min(50, Math.round(Number(b.guests) || 1)));
  const q = await quote(site!.account_id, l!.listing.id, checkIn, checkOut, guests);
  const t = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const d = (b.details && typeof b.details === "object" ? b.details : {}) as Record<string, unknown>;
  const text = await agreementFor(site!.account_id, site!.settings, l!.listing.slug, {
    name: t(b.name, 120), email: t(b.email, 160), phone: t(b.phone, 30),
    address: [t(d.address, 200), t(d.city, 80), t(d.postcode, 20), t(d.country, 60)].filter(Boolean).join(", "),
    check_in: checkIn, check_out: checkOut, guests, total: q.total, currency: q.currency,
  });
  return json({ text, required: site!.settings.sign === "on" });
});
