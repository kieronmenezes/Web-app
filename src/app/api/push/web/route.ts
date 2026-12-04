import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { addBrowser, removeBrowser, vapidKeys } from "@/lib/notifications";

export const dynamic = "force-dynamic";

/** The public key browsers need to subscribe to notifications. */
export const GET = handle(async () => {
  await requireStaff(false, { cleaning: true, maintenance: true, allowInactive: true });
  return json({ key: (await vapidKeys()).publicKey });
});

/** Saves this browser so notifications pop up on it. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true, maintenance: true, allowInactive: true });
  const b = await req.json().catch(() => ({}));
  try { await addBrowser(me.id, (me.links ?? []).filter((id) => id !== me.id), b.subscription); } catch { bad("That browser couldn't be set up for notifications."); }
  return json({ ok: true });
});

export const DELETE = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true, maintenance: true, allowInactive: true });
  const b = await req.json().catch(() => ({}));
  if (typeof b.endpoint === "string") await removeBrowser(b.endpoint, [me.id, ...(me.links ?? [])]);
  return json({ ok: true });
});
