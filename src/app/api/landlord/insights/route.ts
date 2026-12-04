import { handle, json } from "@/lib/http";
import { landlordInsights, requireLandlord, thisMonth } from "@/lib/landlords";

export const dynamic = "force-dynamic";

/** The signed-in landlord's earnings by month for a year (?year=2026, default this year), plus last year's for comparison. */
export const GET = handle(async (req: Request) => {
  const l = await requireLandlord();
  const nowY = Number(thisMonth().slice(0, 4));
  const asked = Number(new URL(req.url).searchParams.get("year"));
  const year = Number.isInteger(asked) && asked >= nowY - 10 && asked <= nowY ? asked : nowY;
  const [data, prev] = await Promise.all([landlordInsights(l, year), landlordInsights(l, year - 1)]);
  return json({ ...data, previous: { year: year - 1, months: prev.months.map((m) => ({ month: m.month, net: m.net })), net: prev.totals.net } });
});
