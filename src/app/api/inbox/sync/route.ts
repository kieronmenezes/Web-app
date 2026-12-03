import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { syncHostawayInbox } from "@/lib/inbox";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** "Refresh": pull the latest conversations and messages from Hostaway now. `?deep=1` reads further back (up to 500 conversations). */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff();
  const deep = new URL(req.url).searchParams.get("deep") === "1";
  return json(await syncHostawayInbox(me.account_id, deep ? 5 : 1));
});
