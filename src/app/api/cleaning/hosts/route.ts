import { db } from "@/lib/db";
import { hashPassword, requireStaff, switchLogin } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { hostLogins } from "@/lib/crew-hosts";

export const dynamic = "force-dynamic";

/** The hosts a cleaner (or maintenance company) works for. */
export const GET = handle(async () => {
  const me = await requireStaff(false, { cleaning: true, maintenance: true, allowInactive: true });
  const hosts = me.cleaning_only || me.maintenance_only ? await hostLogins(me) : [];
  return json({ hosts: hosts.map((h) => ({ as: h.as, host: h.host, current: h.as === me.id })) });
});

/** Updates the cleaner's name, mobile or password at every host at once, so it stays one login. */
export const PATCH = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true, maintenance: true, allowInactive: true });
  if (!me.cleaning_only && !me.maintenance_only) bad("Only cleaning and maintenance logins can do this.", 403);
  const b = await req.json().catch(() => ({}));
  const ids = me.links?.length ? me.links : [me.id];
  const s = await db();
  if (b.password !== undefined) {
    const pw = str(b.password, 200, "Password");
    if (pw.length < 10) bad("Use a password of at least 10 characters.");
    const hash = await hashPassword(pw);
    await s`update technicians set password_hash = ${hash} where id = any(${ids})`;
  }
  if (b.name !== undefined || b.phone !== undefined) {
    const name = b.name !== undefined ? str(b.name, 80, "Name") : null;
    const phone = b.phone !== undefined ? str(b.phone, 30, "Mobile number", false).replace(/[\s-]/g, "") : null;
    if (phone && !/^\+[1-9]\d{6,14}$/.test(phone)) bad("Enter the mobile number in international format, like +447700900123.");
    await s`update technicians set name = coalesce(${name}, name), phone = coalesce(${phone}, phone) where id = any(${ids})`;
  }
  return json({ ok: true });
});

/** The cleaner stops working for one host. That host sees them as switched off and can add them again later. */
export const DELETE = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true, maintenance: true, allowInactive: true });
  const as = new URL(req.url).searchParams.get("as") ?? "";
  if (!me.links?.includes(as)) bad("That host isn't one of yours.", 404);
  const others = me.links!.filter((id) => id !== as);
  if (as === me.id) await switchLogin(me, others[0], req);
  const s = await db();
  await s`update technicians set active = false where id = ${as} and (cleaning_only or maintenance_only)`;
  return json({ ok: true });
});
