import { requireStaff } from "@/lib/auth";
import { handle, json, str, bad } from "@/lib/http";
import { db } from "@/lib/db";
import { cdb, requireProfile } from "@/lib/connect";
import { twilio, twilioReady, portalUrl } from "@/lib/alerts";

export const dynamic = "force-dynamic";

/** Report a host who breaks the rules (asks for contact details, doesn't honour a stay, doesn't pay). TrustiHost is told. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const p = await requireProfile(me.account_id);
  const b = await req.json().catch(() => ({}));
  const text = str(b.text, 2000, "What happened");
  const s = await cdb();
  const uuid = (v: unknown) => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null;
  const offerId = uuid(b.offerId), listingId = uuid(b.listingId);
  if (!offerId && !listingId) bad("Say which booking or offer this is about.");
  let about: string | null = null, ref = "";
  if (offerId) {
    const [o] = await s<{ account_id: string; lister: string; ref: string }[]>`select o.account_id, l.account_id as lister, l.ref from connect_offers o join connect_listings l on l.id = o.listing_id where o.id = ${offerId}`;
    if (!o || (o.account_id !== me.account_id && o.lister !== me.account_id)) bad("Not found.", 404);
    about = o.account_id === me.account_id ? o.lister : o.account_id; ref = o.ref;
  } else {
    const [l] = await s<{ account_id: string; ref: string }[]>`select account_id, ref from connect_listings where id = ${listingId}`;
    if (!l) bad("Not found.", 404);
    about = l.account_id; ref = l.ref;
  }
  await s`insert into connect_reports (from_account, about_account, listing_id, offer_id, text) values (${me.account_id}, ${about}, ${listingId}, ${offerId}, ${text})`;
  if (twilioReady()) {
    const m = await db();
    const team = await m<{ phone: string }[]>`select t.phone from technicians t join accounts a on a.id = t.account_id where a.is_owner and t.active and t.is_admin and t.receive_alerts and t.phone <> ''`;
    for (const t of team) await twilio("Messages", { To: t.phone, Body: `TrustiHost: Host Connect report from ${p.display_name} about ${ref}: ${text.slice(0, 300)} ${portalUrl("/owner")}` }).catch(() => {});
  }
  return json({ ok: true }, 201);
});
