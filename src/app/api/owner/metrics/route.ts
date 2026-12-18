import { requireOwner } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { ownerMetrics } from "@/lib/owner-metrics";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Everything the TrustiHost Owner Portal shows: revenue, listings, customers, tool usage, demos and the waitlist. */
export const GET = handle(async () => {
  await requireOwner();
  return json(await ownerMetrics());
});
