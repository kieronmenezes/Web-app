import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { nightlyRates, ownProperty, pdb } from "@/lib/property-profile-server";
import { dynamicControls, pushArrivalRules, pushManualPrices } from "@/lib/pricing";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const plus = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/** Prices and minimum stays for each night between from and to. */
export const GET = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  await ownProperty(me.account_id, id);
  const q = new URL(req.url).searchParams;
  const from = DAY.test(q.get("from") ?? "") ? q.get("from")! : new Date().toISOString().slice(0, 10);
  const to = DAY.test(q.get("to") ?? "") ? q.get("to")! : plus(from, 42);
  return json({ rates: (await nightlyRates([id], from, to))[id], dynamic: await dynamicControls(me.account_id, id).catch(() => false) });
});

/**
 * Set or clear the price and minimum stay for nights from `from` up to and including `to`.
 * A value of null puts that night back to the home's standard setting; leaving a value out keeps it.
 */
export const PUT = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  await ownProperty(me.account_id, id);
  const b = await req.json().catch(() => ({}));
  if (!DAY.test(b.from ?? "") || !DAY.test(b.to ?? "") || b.to < b.from) bad("Choose the dates to change.");
  const nights: string[] = [];
  for (let d = b.from as string; d <= b.to && nights.length <= 366; d = plus(d, 1)) nights.push(d);
  if (nights.length > 366) bad("Change up to a year at a time.");
  const price = b.price === undefined ? undefined : b.price === null || b.price === "" ? null : Number(b.price);
  const min = b.minStay === undefined ? undefined : b.minStay === null || b.minStay === "" ? null : Number(b.minStay);
  if (price !== undefined && price !== null && (!Number.isFinite(price) || price < 0 || price > 100000)) bad("Enter a nightly price between 0 and 100,000.");
  if (min !== undefined && min !== null && (!Number.isInteger(min) || min < 1 || min > 365)) bad("Enter a minimum stay between 1 and 365 nights.");
  const flag = (v: unknown) => (v === undefined ? undefined : !!v);
  const noIn = flag(b.noCheckin), noOut = flag(b.noCheckout);
  const note = b.note === undefined ? undefined : b.note === null ? null : String(b.note).trim().slice(0, 500) || null;
  if (price !== undefined && await dynamicControls(me.account_id, id)) bad("Dynamic Pricing is setting this listing's prices. Turn it off in Dynamic Pricing to set prices by hand.", 409);
  const s = await pdb();
  await s.begin(async (tx) => {
    for (const day of nights) {
      await tx`insert into property_days (property_id, day, price, min_stay, no_checkin, no_checkout, note)
        values (${id}, ${day}, ${price ?? null}, ${min ?? null}, ${noIn ?? false}, ${noOut ?? false}, ${note ?? null})
        on conflict (property_id, day) do update set
          price = case when ${price === undefined} then property_days.price else excluded.price end,
          min_stay = case when ${min === undefined} then property_days.min_stay else excluded.min_stay end,
          no_checkin = case when ${noIn === undefined} then property_days.no_checkin else excluded.no_checkin end,
          no_checkout = case when ${noOut === undefined} then property_days.no_checkout else excluded.no_checkout end,
          note = case when ${note === undefined} then property_days.note else excluded.note end`;
    }
    await tx`delete from property_days where property_id = ${id} and price is null and min_stay is null and not no_checkin and not no_checkout and note is null`;
  });
  // Not on Dynamic Pricing: the hand-set price (or the standard price, when reset) goes to the booking sites.
  const sites = price !== undefined || min !== undefined
    ? await pushManualPrices(me.account_id, id, b.from, b.to).catch((e) => ({ sent: 0, note: `Saved in TrustiHost, but sending to the booking sites failed: ${(e as Error).message}` }))
    : { sent: 0, note: null as string | null };
  const rules = noIn !== undefined || noOut !== undefined ? await pushArrivalRules(me.account_id, id, b.from, b.to).catch((e) => (e as Error).message) : null;
  return json({ ok: true, nights: nights.length, sent: sites.sent, note: sites.note ?? rules });
});
