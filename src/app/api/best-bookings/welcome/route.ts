import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { keptOverview, saveKeptSettings, sendKeptQuestions } from "@/lib/kept-guests";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Best Bookings → welcome questions for kept guests: settings and which stays have had them. Admins only. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  return json(await keptOverview(me.account_id));
});

/** Saves the settings; when switched on, sends to anyone already inside the window straight away. */
export const PUT = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const settings = await saveKeptSettings(me.account_id, await req.json().catch(() => ({})));
  const r = settings.enabled ? await sendKeptQuestions(me.account_id).catch(() => ({ sent: 0 })) : { sent: 0 };
  return json({ settings, sent: r.sent });
});
