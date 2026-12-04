import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { templates } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

/** The host's WhatsApp templates that Meta has approved. ?fresh=1 skips the 5-minute cache. */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff();
  return json({ templates: await templates(me.account_id, new URL(req.url).searchParams.get("fresh") === "1") });
});
