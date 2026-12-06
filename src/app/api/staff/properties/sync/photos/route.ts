import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { importHostawayPhotos } from "@/lib/hostaway";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Copy the next few Hostaway photos for one listing. Call again while `left` is above 0. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const body = await req.json().catch(() => ({}));
  const id = String(body.id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Choose a listing.");
  return json(await importHostawayPhotos(me.account_id, id));
});
