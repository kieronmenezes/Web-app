import { requireStaff } from "@/lib/auth";
import { handle, json, str } from "@/lib/http";
import { startConnect } from "@/lib/banking";
import { psuOf } from "../psu";

export const dynamic = "force-dynamic";

/** { bank, psu_type: "personal" | "business" } → { url } of the bank's own sign-in page. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  const url = await startConnect(me.account_id, str(b.bank, 200, "Bank"), b.psu_type === "business" ? "business" : "personal", me.name, psuOf(req));
  return json({ url });
});
