import { db } from "@/lib/db";
import { checkPassword, startSession } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";

export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  const email = str(body.email, 200, "Email").toLowerCase();
  const password = str(body.password, 200, "Password");
  const s = await db();
  const [t] = await s<{ id: string; password_hash: string }[]>`select id, password_hash from technicians where lower(email) = ${email} and active`;
  // Same message and similar timing whether or not the email exists.
  const ok = await checkPassword(password, t?.password_hash ?? "$2b$11$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvali");
  if (!t || !ok) bad("That email and password don't match. Check them and try again.", 401);
  await startSession(t.id);
  return json({ ok: true });
});
