import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { homeData, londonDay } from "@/lib/home";

export const dynamic = "force-dynamic";

/** Home: the day (or week) at a glance, the to-do list and the game. */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff();
  const q = new URL(req.url).searchParams;
  const d = q.get("d") || londonDay();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(+new Date(d))) bad("Pick a date.", 400);
  return json(await homeData(me, d, q.get("span") === "week" ? "week" : "day"));
});
