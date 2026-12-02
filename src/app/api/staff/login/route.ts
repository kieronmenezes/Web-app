import { db } from "@/lib/db";
import { checkPassword, startSession } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { accountForRequest } from "@/lib/domains";

export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  const email = str(body.email, 200, "Email").toLowerCase();
  const password = str(body.password, 200, "Password");
  const s = await db();
  const [t] = await s<{ id: string; password_hash: string; account_id: string }[]>`select id, password_hash, account_id from technicians where lower(email) = ${email} and active`;
  // Same message and similar timing whether or not the email exists.
  const ok = await checkPassword(password, t?.password_hash ?? "$2b$11$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvali");
  if (!t || !ok) bad("That email and password don't match. Check them and try again.", 401);
  const here = await accountForRequest(req);
  if (here && here.id !== t.account_id) bad(`This sign-in page is for ${here.name}. Sign in at your own TrustiHost address.`, 403);
  await startSession(t.id, req);
  await s`update technicians set last_login_at = now() where id = ${t.id}`;
  return json({ ok: true });
});
