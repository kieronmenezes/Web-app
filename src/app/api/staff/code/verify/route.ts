import { db } from "@/lib/db";
import { startSession } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { e164 } from "@/lib/guest-sms";
import { accountForRequest } from "@/lib/domains";
import { codeDb, sameCode, staffByPhone } from "@/lib/login-codes";

export const dynamic = "force-dynamic";

/** Checks a texted code and signs the person in. */
export const POST = handle(async (req: Request) => {
  const b = await req.json().catch(() => ({}));
  const phone = e164(str(b.phone, 30, "Mobile number"));
  const code = String(b.code ?? "").replace(/\D/g, "");
  if (!phone || code.length !== 6) bad("Enter the 6-digit code we texted you.");
  const s = await codeDb();
  const [c] = await s<{ id: string; code_hash: string; attempts: number }[]>`
    select id, code_hash, attempts from login_codes where phone = ${phone} and not used and expires_at > now() order by created_at desc limit 1`;
  if (!c) bad("That code has expired. Ask for a new one.", 401);
  if (c.attempts >= 5) bad("Too many wrong tries. Ask for a new code.", 429);
  if (!sameCode(phone!, code, c.code_hash)) {
    await s`update login_codes set attempts = attempts + 1 where id = ${c.id}`;
    bad("That code isn't right. Check the text and try again.", 401);
  }
  await s`update login_codes set used = true where id = ${c.id}`;
  const here = await accountForRequest(req);
  const people = (await staffByPhone(phone!, e164)).filter((p) => !here || p.account_id === here.id);
  if (!people.length) bad(here ? `This number isn't on ${here.name}'s team.` : "This number isn't on a TrustiHost team.", 403);
  // A cleaner or maintenance company that works for several hosts: one code opens every host's login with this number.
  const first = people[0];
  const crew = first.cleaning_only || first.maintenance_only;
  // A texted code proves the phone, which counts as this week's check for a host login too.
  await startSession(first.id, req, crew && !here ? { via: "phone", phone: phone! } : undefined, crew ? undefined : Date.now());
  const m = await db();
  await m`update technicians set last_login_at = now() where id = ${first.id}`;
  return json({ ok: true });
});
