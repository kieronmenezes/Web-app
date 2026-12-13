import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { londonDay } from "@/lib/home";
import { suggestions, setSuggestion } from "@/lib/suggestions";

export const dynamic = "force-dynamic";

/** Suggestions on Home: what's worth doing next. */
export const GET = handle(async () => {
  const me = await requireStaff();
  if (me.cleaning_only || me.maintenance_only) return json({ items: [], resolved: 0 });
  return json(await suggestions(me, londonDay()));
});

/** "Not now" (back in a week) or "Dismiss". */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff();
  const body = await req.json().catch(() => ({}));
  const how = body.how === "dismiss" ? "dismiss" : body.how === "later" ? "later" : null;
  if (!how) bad("Choose Not now or Dismiss.", 400);
  await setSuggestion(me.account_id, str(body.key, 200, "Suggestion"), how!);
  return json({ ok: true });
});
