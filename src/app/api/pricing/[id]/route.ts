import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { HORIZON, listingNights, priceListing, pushPrices, saveSettings } from "@/lib/pricing";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const idOf = async (ctx: { params: Promise<{ id: string }> }) => { const { id } = await ctx.params; if (!/^[0-9a-f-]{36}$/i.test(id)) bad("Listing not found.", 404); return id; };
const ukToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });

/** One listing's settings and nightly prices (?from=YYYY-MM-DD&days=42). */
export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const id = await idOf(ctx);
  const q = new URL(req.url).searchParams;
  const today = ukToday();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(q.get("from") ?? "") && q.get("from")! >= today ? q.get("from")! : today;
  const days = Math.min(HORIZON, Math.max(1, Number(q.get("days")) || 42));
  return json(await listingNights(me.account_id, id, from, days));
});

/** Saves the settings, then works the prices out again (and sends them, if switched on). */
export const PUT = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff(true);
  const id = await idOf(ctx);
  const s = await saveSettings(me.account_id, id, await req.json().catch(() => ({})));
  let priced = 0, sent = 0, pushError: string | null = null;
  if (s.enabled) {
    priced = (await priceListing(me.account_id, id)).nights;
    try { sent = (await pushPrices(me.account_id, id)).sent; } catch (e) { pushError = (e as Error).message; }
  }
  return json({ settings: s, priced, sent, pushError });
});
