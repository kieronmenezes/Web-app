import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { chooseLive, liveListings } from "@/lib/repull-slots";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Which listings are live on the booking sites under the host's TrustiHost plan. Admins only. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  return json(await liveListings(me.account_id));
});

/** { id, choice: "on" | "off" | null }: the host picks which listings stay live. Repull follows straight away. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  const choice = b.choice === "on" || b.choice === "off" ? b.choice : null;
  if (typeof b.id !== "string") bad("Unknown listing.");
  try { const r = await chooseLive(me.account_id, b.id, choice); return json({ ok: true, result: r, ...(await liveListings(me.account_id)) }); }
  catch (e) { const err = e as Error & { status?: number }; if (err.status === 400) bad(err.message); throw e; }
});
