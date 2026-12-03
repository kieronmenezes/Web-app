import { currentStaff, switchLogin } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";

export const dynamic = "force-dynamic";

/** A cleaner who works for several hosts moves to their login at another host (same sign-in, no password). */
export const POST = handle(async (req: Request) => {
  const me = await currentStaff();
  if (!me) bad("Sign in first.", 401);
  const b = await req.json().catch(() => ({}));
  const to = str(b.id, 40, "Host");
  if (to !== me!.id) await switchLogin(me!, to, req);
  return json({ ok: true });
});
