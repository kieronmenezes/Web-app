import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { compareCalendar } from "@/lib/repull";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** "Compare with Airbnb": one listing's next 60 nights as Repull, Airbnb and TrustiHost each see them. */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff();
  const id = new URL(req.url).searchParams.get("property");
  if (!id) bad("Which listing?");
  return json(await compareCalendar(me.account_id, id!));
});
