import { timingSafeEqual } from "crypto";
import { handle, json, bad } from "@/lib/http";
import { runAll } from "@/lib/pricing";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Called by Vercel Cron every morning (see vercel.json): every Dynamic Pricing listing's next 12 months, worked out again and sent. */
export const GET = handle(async (req: Request) => {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(req.headers.get("authorization") || ""), want = Buffer.from(`Bearer ${secret}`);
  if (!secret || given.length !== want.length || !timingSafeEqual(given, want)) bad("Not allowed.", 401);
  return json(await runAll(270_000));
});
