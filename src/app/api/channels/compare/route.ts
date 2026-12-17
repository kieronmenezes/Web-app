import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { IMPORT_SITE_BLOCKS, addSiteBlocks, compareCalendar, openSiteNights, pullCalendar, repullCred } from "@/lib/repull";
import { getAccount } from "@/lib/billing";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** "Compare with Airbnb": one listing's next 12 months of nights as Repull, Airbnb and TrustiHost each see them. */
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
  const body = await req.json().catch(() => ({}));
  // "Open these nights": reopen nights that are closed on Airbnb / in Repull but open in TrustiHost.
  if (body.action === "open") {
    const nights: string[] = Array.isArray(body.nights) ? body.nights.filter((d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 400) : [];
    if (!nights.length) bad("No nights to open.");
    const o = await openSiteNights(me.account_id, id!, nights);
    return json({ ...(await compareCalendar(me.account_id, id!)), openResult: o });
  }
  const key = await repullCred(await getAccount(me.account_id));
  if (!key) bad("Connect your booking sites first.");
  const r = await pullCalendar(me.account_id, key!, id!);
  let c = await compareCalendar(me.account_id, id!);
  // Anything still closed on Airbnb or in Repull but open here is added directly as a block, so the Calendar matches.
  const miss = c.days.filter((d) => (d.airbnb === true || d.repull === true) && !d.trustihost && (!c.windowFrom || d.date < c.windowFrom)
    && (IMPORT_SITE_BLOCKS || (c.held ?? []).includes(d.date)) && !(c.opened ?? []).includes(d.date)).map((d) => d.date).sort();
  if (miss.length) { await addSiteBlocks(me.account_id, id!, miss, new Set(c.held ?? [])); c = await compareCalendar(me.account_id, id!); }
  return json({ ...c, pulled: r.blocked + miss.length });
});
