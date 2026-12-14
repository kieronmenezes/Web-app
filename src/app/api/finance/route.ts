import { requireStaff } from "@/lib/auth";
import { bad, handle, json } from "@/lib/http";
import { finance } from "@/lib/finance";

export const dynamic = "force-dynamic";

/** Best Bookings revenue per home, less turnover cleaning, month by month. ?from=YYYY-MM&to=YYYY-MM */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const u = new URL(req.url);
  const from = u.searchParams.get("from") ?? "", to = u.searchParams.get("to") ?? "";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(from) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(to) || from > to) bad("Choose a valid date range.");
  const [fy, fm] = from.split("-").map(Number), [ty, tm] = to.split("-").map(Number);
  if ((ty - fy) * 12 + tm - fm > 24) bad("Choose up to 2 years at a time.");
  return json(await finance(me.account_id, from, to));
});
