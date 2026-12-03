import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { unbilledCleans } from "@/lib/invoices";

export const dynamic = "force-dynamic";

/** Finished cleans at one host that haven't been invoiced yet. */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true });
  const q = new URL(req.url).searchParams;
  return json({ cleans: await unbilledCleans(me, q.get("as") ?? "", q.get("except") ?? undefined) });
});
