import { hashPassword } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { landlordForInvite, ldb, startLandlordSession } from "@/lib/landlords";

export const dynamic = "force-dynamic";

/** Checks an invite link. */
export const GET = handle(async (req: Request) => {
  const l = await landlordForInvite(new URL(req.url).searchParams.get("t") ?? "");
  if (!l) bad("This link has expired or has already been used. Ask your property manager for a new one.", 404);
  return json({ name: l.name, email: l.email, host: l.host });
});

/** The landlord chooses their password from the invite link, and is signed in. */
export const POST = handle(async (req: Request) => {
  const b = await req.json().catch(() => ({}));
  const l = await landlordForInvite(str(b.token, 80, "Link"));
  if (!l) bad("This link has expired or has already been used. Ask your property manager for a new one.", 404);
  const pw = str(b.password, 200, "Password");
  if (pw.length < 10) bad("Use a password of at least 10 characters.");
  if (!l.email) bad("Your property manager needs to add your email address first, as it's how you sign in.");
  const s = await ldb();
  await s`update landlords set password_hash = ${await hashPassword(pw)}, invite_hash = null, invite_expires = null where id = ${l.id}`;
  await startLandlordSession(l.id, req);
  return json({ ok: true });
});
