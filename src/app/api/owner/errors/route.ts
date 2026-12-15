import { requireOwner } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { recentErrors, resolveErrors } from "@/lib/errlog";

export const dynamic = "force-dynamic";

/** Owner only: errors hosts and the owner have seen (last 30 days). */
export const GET = handle(async (req: Request) => {
  await requireOwner();
  const all = new URL(req.url).searchParams.get("all") === "1";
  return json({ errors: await recentErrors(300, all) });
});

/** { ids: string[] } or { all: true }: mark errors as dealt with. */
export const POST = handle(async (req: Request) => {
  await requireOwner();
  const b = await req.json().catch(() => ({})) as { ids?: unknown; all?: unknown };
  await resolveErrors(b.all === true ? "all" : Array.isArray(b.ids) ? b.ids.filter((x): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x)) : []);
  return json({ ok: true, errors: await recentErrors(300) });
});
