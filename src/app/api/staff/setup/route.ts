import { db } from "@/lib/db";
import { hashPassword, startSession } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { timingSafeEqual } from "crypto";

export const dynamic = "force-dynamic";

/** Creates the first admin account. Only works while there are no team members. */
export const POST = handle(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  const code = process.env.SETUP_CODE;
  if (code) {
    const given = Buffer.from(String(body.setupCode ?? "")), want = Buffer.from(code);
    if (given.length !== want.length || !timingSafeEqual(given, want)) bad("That setup code is wrong. It's the SETUP_CODE value in the app's settings.", 403);
  }
  const name = str(body.name, 80, "Name");
  const email = str(body.email, 200, "Email").toLowerCase();
  const phone = str(body.phone, 30, "Mobile number", false);
  const password = str(body.password, 200, "Password");
  if (password.length < 10) bad("Use a password of at least 10 characters.");
  if (!/^\S+@\S+\.\S+$/.test(email)) bad("Enter a valid email address.");
  const s = await db();
  const created = await s.begin(async (tx) => {
    await tx`lock table technicians in exclusive mode`;
    const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from technicians`;
    if (n > 0) return null;
    const [t] = await tx<{ id: string }[]>`insert into technicians (name, email, phone, password_hash, is_admin) values (${name}, ${email}, ${phone}, ${await hashPassword(password)}, true) returning id`;
    return t;
  });
  if (!created) bad("Setup is already done. Sign in instead.", 409);
  await startSession(created.id);
  return json({ ok: true });
});
