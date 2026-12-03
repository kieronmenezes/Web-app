import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { allMyCleans } from "@/lib/crew-hosts";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** A cleaner's own cleans across every host they work for (?view=today or open). */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true, allowInactive: true });
  const view = new URL(req.url).searchParams.get("view") === "today" ? "today" : "open";
  return json(await allMyCleans(me, view));
});
