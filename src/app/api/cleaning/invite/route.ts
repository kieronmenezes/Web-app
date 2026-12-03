import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { crewOf } from "@/lib/crew-messages";
import { e164 } from "@/lib/guest-sms";
import { twilio, twilioReady, portalUrl } from "@/lib/alerts";
import { getAccount } from "@/lib/billing";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Texts a cleaner a link to the app and tells them to sign in with their mobile number. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  const cleaner = (await crewOf(me.account_id)).find((c) => c.id === b.cleanerId);
  if (!cleaner) bad("That cleaner isn't on your team.", 404);
  const phone = e164(cleaner!.phone);
  if (!phone) bad(`Add a mobile number for ${cleaner!.name} first.`);
  if (!twilioReady()) bad("Text messages aren't set up yet, so the invite can't be sent.");
  const account = await getAccount(me.account_id);
  const host = account?.name ?? "Your host";
  // The app always signs in at the main address, so one sign-in covers every host the cleaner works for.
  const link = process.env.NEXT_PUBLIC_APP_STORE_URL || portalUrl("/app", null);
  const s = await db();
  const [other] = await s`select 1 from technicians where active and cleaning_only and account_id <> ${me.account_id} and id <> ${cleaner!.id}
    and (lower(email) = lower(${(await s<{ email: string }[]>`select email from technicians where id = ${cleaner!.id}`)[0].email})
      or regexp_replace(phone, '[^0-9]', '', 'g') like ${"%" + phone!.replace(/\D/g, "").slice(-9)}) limit 1`;
  const body = other
    ? `${host} has added you to their cleaning team on TrustiHost. Open the TrustiHost app and sign in as usual: you'll see ${host}'s cleans alongside your other hosts'. No app yet? ${link}`
    : `${host} has added you to their cleaning team on TrustiHost. Get the app here: ${link}\nThen sign in with this mobile number. We'll text you a code.`;
  await twilio("Messages", { To: phone!, Body: body });
  return json({ ok: true, to: phone, already: !!other });
});
