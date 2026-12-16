import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { compareCalendar, pullCalendar, repullCred } from "@/lib/repull";
import { getAccount } from "@/lib/billing";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** "Compare with Airbnb": one listing's next 60 nights as Repull, Airbnb and TrustiHost each see them. */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff();
  const id = new URL(req.url).searchParams.get("property");
  if (!id) bad("Which listing?");
  return json(await compareCalendar(me.account_id, id!));
});

/** "Bring them in now": reads this one listing's closed nights straight away, then compares again. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const id = new URL(req.url).searchParams.get("property");
  if (!id) bad("Which listing?");
  const key = await repullCred(await getAccount(me.account_id));
  if (!key) bad("Connect your booking sites first.");
  const r = await pullCalendar(me.account_id, key!, id!);
  return json({ ...(await compareCalendar(me.account_id, id!)), pulled: r.blocked });
});
