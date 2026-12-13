import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { bankReady, bankSetupProblem, connections, redirectUrl } from "@/lib/banking";
import { enduteReady, enduteSetupProblem } from "@/lib/endute";

export const dynamic = "force-dynamic";

/**
 * Bank connections for the Bills portal. Admins only. Hosts connect through Enable Banking; the owner account can also
 * use Endute (personal use only, so never offered to other hosts).
 */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  const endute = me.is_owner && enduteReady();
  const ready = bankReady() || endute;
  return json({
    ready,
    endute,
    enable: bankReady(),
    // Setup details are only for the people who run TrustiHost.
    setup: !ready && me.is_owner ? { problem: bankSetupProblem(), endute: enduteSetupProblem(), redirect: redirectUrl() } : null,
    connections: ready ? await connections(me.account_id) : [],
  });
});
