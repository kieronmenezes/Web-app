import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { forgetDevice, registerDevice } from "@/lib/push";

export const dynamic = "force-dynamic";
const ok = (t: unknown): t is string => typeof t === "string" && /^[0-9a-fA-F]{32,200}$/.test(t);

/** The iPhone app calls this after the person allows notifications. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true, maintenance: true });
  const b = await req.json().catch(() => ({}));
  if (!ok(b.token)) bad("That isn't a device token.");
  await registerDevice(me.id, b.token, b.platform === "android" ? "android" : "ios", (me.links ?? []).filter((id) => id !== me.id));
  return json({ ok: true });
});

/** Called on sign-out so the phone stops getting this person's notifications. */
export const DELETE = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true, maintenance: true });
  const b = await req.json().catch(() => ({}));
  if (ok(b.token)) await forgetDevice(me.id, b.token);
  return json({ ok: true });
});
