import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { KINDS, prefsOf, savePrefs, type Kind } from "@/lib/notifications";
import { isHostSide } from "@/lib/crew-messages";

export const dynamic = "force-dynamic";

/** Which notifications this person gets, and how (phone app, browser, text: off / if missed / always). */
export const GET = handle(async () => {
  const me = await requireStaff(false, { cleaning: true, maintenance: true, allowInactive: true });
  const prefs = await prefsOf(me.id);
  const host = isHostSide(me), cleaner = me.cleaning_only || me.is_cleaner;
  const kinds = (Object.keys(KINDS) as Kind[]).filter((k) => (KINDS[k].side === "host" && host) || (KINDS[k].side === "cleaner" && cleaner));
  return json({ kinds: kinds.map((k) => ({ key: k, label: KINDS[k].label, ...prefs[k] })), hasPhone: !!me.phone });
});

export const PUT = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true, maintenance: true, allowInactive: true });
  const b = await req.json().catch(() => ({}));
  const cur = await prefsOf(me.id);
  for (const k of Object.keys(KINDS) as Kind[]) if (b?.[k] && typeof b[k] === "object") cur[k] = { ...cur[k], ...b[k] };
  // A cleaner who works for several hosts has one set of choices.
  await savePrefs(me.links?.length ? me.links : [me.id], cur);
  return json({ ok: true });
});
