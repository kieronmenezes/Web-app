import { randomUUID } from "crypto";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { accountProperties, channelDb } from "@/lib/channels";
import { pushCalendarSoon, pushListingNow } from "@/lib/repull";
import { money, monthlyRent, monthlyTotal } from "@/lib/booking-money";

export const dynamic = "force-dynamic";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Add a direct booking or block dates (owner stay, maintenance). It's sent to every platform through the export links. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff();
  const body = await req.json().catch(() => ({}));
  const propertyId = str(body.propertyId, 40, "Listing");
  const checkIn = str(body.checkIn, 10, "Check-in"), checkOut = str(body.checkOut, 10, "Check-out");
  if (!DATE.test(checkIn) || !DATE.test(checkOut)) bad("Enter dates as YYYY-MM-DD.");
  if (checkOut <= checkIn) bad("Check-out must be after check-in.");
  const kind = body.kind === "blocked" ? "blocked" : "booking";
  const guest = str(body.guestName, 120, "Guest name", false);
  const { total: typed, currency, guests } = money(body);
  const monthly = kind === "booking" ? monthlyRent(body) : null;
  const total = monthly !== null ? monthlyTotal(checkIn, checkOut, monthly) : typed;
  const props = await accountProperties(me.account_id);
  if (!props.some((p) => p.id === propertyId)) bad("Choose one of your listings.", 404);
  const t = await channelDb(me.account_id);
  const [b] = await t<{ id: string }[]>`insert into bookings (property_id, channel, source, external_id, check_in, check_out, kind, guest_name, note, total, currency, guests, monthly)
    values (${propertyId}, 'direct', 'manual', ${randomUUID()}, ${checkIn}, ${checkOut}, ${kind}, ${guest || null}, ${str(body.note, 500, "Note", false) || null},
      ${kind === "booking" ? total : null}, ${kind === "booking" && total !== null ? currency : null}, ${kind === "booking" ? guests : null}, ${monthly}) returning id`;
  if (kind !== "blocked") { pushCalendarSoon(me.account_id); return json({ id: b.id }, 201); }
  // A block: send it to the booking sites now and check Airbnb shows it, so the host knows straight away.
  const sites = await pushListingNow(me.account_id, propertyId, checkIn, checkOut, true);
  return json({ id: b.id, ...sites }, 201);
});

