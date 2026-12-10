import { db } from "@/lib/db";
import { handle, json, str } from "@/lib/http";
import { accountForRequest } from "@/lib/domains";
import { requestReset, resetReady } from "@/lib/password-reset";

export const dynamic = "force-dynamic";

/** Whether password reset by email is switched on (it needs the email service). */
export const GET = handle(async () => json({ ready: resetReady() }));

/** Emails a reset link. Always gives the same answer, so nobody can use it to find out who has an account. */
export const POST = handle(async (req: Request) => {
  const b = await req.json().catch(() => ({}));
  const email = str(b.email, 200, "Email");
  const kind = b.for === "landlord" ? "landlord" : "staff";
  const here = await accountForRequest(req);
  let sub: string | null = null;
  if (here) { const s = await db(); [{ subdomain: sub } = { subdomain: null }] = await s<{ subdomain: string | null }[]>`select subdomain from accounts where id = ${here.id}`; }
  await requestReset(kind, email, here ? { id: here.id, subdomain: sub } : null, new URL(req.url).origin);
  return json({ ok: true });
});
