import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { importRepullPhotos } from "@/lib/repull";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Copy the next few photos for one listing from Airbnb (through Repull). Call again while `left` is above 0. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  const id = String(b.id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Choose a listing.");
  return json(await importRepullPhotos(me.account_id, id));
});
