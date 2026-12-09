import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { hospitableStatus, removeHospitable, saveHospitableToken, syncHospitable } from "@/lib/hospitable";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Is Hospitable connected, and what's come in from it. */
export const GET = handle(async () => {
  const me = await requireStaff(true);
  return json(await hospitableStatus(me.account_id));
});

/** {action: "connect", token} | {action: "sync"} | {action: "disconnect"} */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  switch (b.action) {
    case "connect": {
      await saveHospitableToken(me.account_id, String(b.token ?? ""));
      const sync = await syncHospitable(me.account_id).catch((e) => ({ error: (e as Error).message }));
      return json({ ok: true, sync, status: await hospitableStatus(me.account_id) });
    }
    case "sync": return json({ sync: await syncHospitable(me.account_id), status: await hospitableStatus(me.account_id) });
    case "disconnect": await removeHospitable(me.account_id); return json({ ok: true, status: await hospitableStatus(me.account_id) });
    default: bad("Unknown action.");
  }
});
