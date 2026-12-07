import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { requireInbox } from "@/lib/inbox";
import { autoSettings, saveSettings } from "@/lib/reviews";

export const dynamic = "force-dynamic";

/** Automatic review replies: settings and templates. */
export const GET = handle(async () => {
  const me = await requireStaff();
  await requireInbox(me.account_id);
  return json({ ...(await autoSettings(me.account_id)), canEdit: me.is_admin });
});

/** Turn automatic replies on/off and choose which reviews get one (admins). */
export const PUT = handle(async (req: Request) => {
  const me = await requireStaff(true);
  await requireInbox(me.account_id);
  const b = await req.json().catch(() => ({}));
  return json({ ...(await saveSettings(me.account_id, {
    auto_on: typeof b.auto_on === "boolean" ? b.auto_on : undefined, min_rating: Number(b.min_rating) || undefined,
    delay_minutes: b.delay_minutes === undefined ? undefined : Number(b.delay_minutes), sites: Array.isArray(b.sites) ? b.sites.map(String) : undefined,
  }, me.name)), canEdit: true });
});
