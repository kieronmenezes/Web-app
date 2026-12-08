import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { bankReady, bankSetupProblem, connections, redirectUrl } from "@/lib/banking";

export const dynamic = "force-dynamic";

/** Bank connections for the Bills portal (Open Banking through Enable Banking). Admins only. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  const ready = bankReady();
  return json({
    ready,
    // Setup details are only for the people who run TrustiHost.
    setup: !ready && me.is_owner ? { problem: bankSetupProblem(), redirect: redirectUrl() } : null,
    connections: ready ? await connections(me.account_id) : [],
  });
});
