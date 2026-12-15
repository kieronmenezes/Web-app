import { timingSafeEqual } from "crypto";
import { handle, json, bad } from "@/lib/http";
import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Called by Vercel Cron every 4 minutes (see vercel.json). Neon puts the database to sleep after
 * about 5 quiet minutes, and the first visit after that can fail while it wakes up. A tiny query
 * this often keeps it awake, so cleaners and hosts never hit a sleeping database.
 * (Every account's database lives on the same Neon server, so one ping keeps them all awake.)
 */
export const GET = handle(async (req: Request) => {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(req.headers.get("authorization") || ""), want = Buffer.from(`Bearer ${secret}`);
  if (!secret || given.length !== want.length || !timingSafeEqual(given, want)) bad("Not allowed.", 401);
  const started = Date.now();
  await sql()`select 1`;
  return json({ ok: true, ms: Date.now() - started });
});
