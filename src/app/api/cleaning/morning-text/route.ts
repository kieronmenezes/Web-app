import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { requireCleaningPlan } from "@/lib/cleaning";
import { morningSettings, saveMorningSettings, testMorningText, TIMES } from "@/lib/morning-text";

export const dynamic = "force-dynamic";

/** Your morning cleaning text: whether it's on, when, and to which mobile. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  await requireCleaningPlan(me.account_id);
  return json({ ...(await morningSettings(me.id)), times: TIMES });
});

/** { on, time } to change it, or { test: true } to send one now. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  await requireCleaningPlan(me.account_id);
  const b = await req.json().catch(() => ({}));
  if (b.test === true) {
    try { await testMorningText(me.account_id, me.id); } catch (e) { bad((e as Error).message); }
    return json({ ok: true });
  }
  if (typeof b.on !== "boolean") bad("Say on or off.");
  if (b.on && !(await morningSettings(me.id)).phone) bad("Add your mobile number first (Account → Mobile for job texts).");
  await saveMorningSettings(me.id, b.on, typeof b.time === "string" ? b.time : "07:00");
  return json({ ok: true });
});
