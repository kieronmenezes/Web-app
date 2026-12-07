import { db } from "@/lib/db";
import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { encrypt } from "@/lib/crypto";
import { getAccount } from "@/lib/billing";
import { e164 } from "@/lib/phone";
import { checkTwilio, hookUrl, linkTwilio, waCreds } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

/** Whether this host's WhatsApp number is connected, and the address to paste into Twilio. Never returns the token. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  const a = await getAccount(me.account_id);
  const c = waCreds(a);
  return json({ connected: !!c, sid: a?.wa_sid ?? null, number: a?.wa_number ?? null, tokenEnd: c ? c.token.slice(-4) : null, hookUrl: hookUrl(me.account_id),
    lastHook: a?.wa_last_hook_at ? { at: a.wa_last_hook_at, result: a.wa_last_hook } : null });
});

/** Saves (or changes) the host's Twilio WhatsApp details. The auth token is checked with Twilio, then stored encrypted. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  const a = await getAccount(me.account_id);
  const sid = str(b.sid, 64, "Account SID");
  if (!/^AC[0-9a-f]{32}$/i.test(sid)) bad("The Account SID starts with AC and has 34 characters. Copy it from the Twilio Console home page.");
  const typed = typeof b.token === "string" ? b.token.trim() : "";
  // Leaving the token blank keeps the saved one (so it never has to be shown again).
  const token = typed || (a?.wa_sid === sid ? waCreds(a)?.token : "") || "";
  if (!token) bad("Enter your Twilio auth token.");
  if (!/^[0-9a-zA-Z]{32}$/.test(token)) bad("The auth token is 32 letters and numbers. Copy it from the Twilio Console home page.");
  const number = e164(String(b.number ?? "").replace(/^whatsapp:/, ""));
  if (!number) bad("That doesn't look like a phone number. Type your WhatsApp business number like 07700 900123, or with its country code if it isn't a UK number.");
  await checkTwilio({ sid, token });
  const s = await db();
  const [other] = await s`select 1 from accounts where wa_number = ${number} and id <> ${me.account_id}`;
  if (other) bad("That WhatsApp number is already connected to another TrustiHost account.", 409);
  await s`update accounts set wa_sid = ${sid}, wa_token_enc = ${encrypt(token)}, wa_number = ${number}, wa_last_hook_at = null, wa_last_hook = null where id = ${me.account_id}`;
  const link = await linkTwilio(me.account_id).catch((): { ok: false; done: string[]; problem: string } => ({ ok: false, done: [], problem: "Couldn't reach Twilio to set it up. Try \"Set up Twilio for me\" again in a minute." }));
  return json({ ok: true, hookUrl: hookUrl(me.account_id), link });
});

/** Points Twilio at TrustiHost again (sets the WhatsApp sender's incoming-message address). */
export const PUT = handle(async () => {
  const me = await requireStaff(true);
  return json({ link: await linkTwilio(me.account_id) });
});

/** Disconnects WhatsApp. Conversations stay in TrustiHost. */
export const DELETE = handle(async () => {
  const me = await requireStaff(true);
  const s = await db();
  await s`update accounts set wa_sid = null, wa_token_enc = null, wa_number = null where id = ${me.account_id}`;
  return json({ ok: true });
});
