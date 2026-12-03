import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { crewOf } from "@/lib/crew-messages";
import { e164 } from "@/lib/guest-sms";
import { twilio, twilioReady, portalUrl } from "@/lib/alerts";
import { getAccount } from "@/lib/billing";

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
  const link = process.env.NEXT_PUBLIC_APP_STORE_URL || portalUrl("/app", account?.subdomain ?? null);
  await twilio("Messages", { To: phone!, Body: `${account?.name ?? "Your host"} has added you to their cleaning team on TrustiHost. Get the app here: ${link}\nThen sign in with this mobile number. We'll text you a code.` });
  return json({ ok: true, to: phone });
});
