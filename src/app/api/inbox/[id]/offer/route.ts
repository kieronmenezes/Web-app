import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { previewOffer, sendOffer, withdrawOffer } from "@/lib/inbox";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const UUID = /^[0-9a-f-]{36}$/i;
const num = (v: unknown) => (v === "" || v === null || v === undefined ? undefined : Number(v));

/** Send the guest a special offer on Airbnb / Vrbo, or (`preview: true`, Vrbo) see what the guest would pay without sending. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  if (!UUID.test(id)) bad("Conversation not found.", 404);
  const b = await req.json().catch(() => ({}));
  const x = {
    checkIn: String(b.checkIn ?? ""), checkOut: String(b.checkOut ?? ""), adults: Number(b.adults), children: Number(b.children ?? 0),
    totalPrice: num(b.totalPrice), rentalAmount: num(b.rentalAmount), cleaning: num(b.cleaning), deposit: num(b.deposit), message: typeof b.message === "string" ? b.message : undefined,
  };
  if (b.preview === true) return json(await previewOffer(me.account_id, id, x));
  return json({ offer: await sendOffer(me.account_id, id, x, me.name) }, 201);
});

/** Withdraw the special offer (if the guest hasn't booked it). */
export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  if (!UUID.test(id)) bad("Conversation not found.", 404);
  return json(await withdrawOffer(me.account_id, id));
});
