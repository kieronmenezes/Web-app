import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { agentListings } from "@/lib/photo-agent";
import { aiConfigured } from "@/lib/ai";

export const dynamic = "force-dynamic";

/** Trusti Agent → Photo Agent: the listings it can work on. Admins only. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  return json({ listings: await agentListings(me.account_id), ai: aiConfigured() });
});
