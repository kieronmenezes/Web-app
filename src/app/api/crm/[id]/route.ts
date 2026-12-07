import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { addNote, deleteGuest, deleteNote, guestById, mergeGuests, saveGuest, separateStay, TAGS } from "@/lib/crm";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  return json({ ...(await guestById(me.account_id, id)), tags: TAGS });
});

/** Save the guest's details. */
export const PUT = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  await guestById(me.account_id, id);
  await saveGuest(me.account_id, id, await req.json().catch(() => ({})));
  return json(await guestById(me.account_id, id));
});

/** Notes, merging two profiles of the same person, and separating a stay that belongs to someone else. */
export const POST = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  const b = await req.json().catch(() => ({}));
  if (b.action === "note") await addNote(me.account_id, id, me.name, String(b.body ?? ""));
  else if (b.action === "delete-note") await deleteNote(me.account_id, id, String(b.noteId ?? ""));
  else if (b.action === "merge") { await guestById(me.account_id, String(b.from ?? "")); await mergeGuests(me.account_id, id, String(b.from)); }
  else if (b.action === "separate") return json({ id: await separateStay(me.account_id, id, String(b.bookingId ?? "")) });
  else bad("Unknown action.");
  return json(await guestById(me.account_id, id));
});

export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  const me = await requireStaff(true);
  const { id } = await ctx.params;
  await deleteGuest(me.account_id, id);
  return json({ ok: true });
});
