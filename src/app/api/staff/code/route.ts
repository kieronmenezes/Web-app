import { handle, json, bad, str } from "@/lib/http";
import { e164 } from "@/lib/guest-sms";
import { twilio, twilioReady } from "@/lib/alerts";
import { codeDb, codeHash, newCode, staffByPhone } from "@/lib/login-codes";

export const dynamic = "force-dynamic";

/** Texts a sign-in code to a mobile number saved on a team member's login. */
export const POST = handle(async (req: Request) => {
  const b = await req.json().catch(() => ({}));
  const phone = e164(str(b.phone, 30, "Mobile number"));
  if (!phone) bad("Enter your mobile number, for example 07700 900123.");
  if (!twilioReady()) bad("Sign-in by text isn't available yet. Sign in with your email and password.");
  const s = await codeDb();
  const [{ n }] = await s<{ n: number }[]>`select count(*)::int as n from login_codes where phone = ${phone} and created_at > now() - interval '15 minutes'`;
  if (n >= 3) bad("We've sent a few codes already. Wait 15 minutes, then try again.", 429);
  const people = await staffByPhone(phone!, e164);
  // Same answer whether or not the number is on a team, so numbers can't be checked from outside.
  if (people.length) {
    const code = newCode();
    await s`insert into login_codes (phone, code_hash, expires_at) values (${phone}, ${codeHash(phone!, code)}, now() + interval '10 minutes')`;
    await twilio("Messages", { To: phone!, Body: `${code} is your TrustiHost sign-in code. It expires in 10 minutes. Don't share it with anyone.` });
  } else {
    await s`insert into login_codes (phone, code_hash, expires_at, used) values (${phone}, 'none', now(), true)`;
  }
  return json({ ok: true, phone });
});
