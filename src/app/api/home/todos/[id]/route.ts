import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { deleteTodo, tickTodo } from "@/lib/home";

export const dynamic = "force-dynamic";
const ID = /^[0-9a-f-]{36}$/i;

/** Tick or untick a to-do. */
export const PATCH = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  if (!ID.test(id)) bad("To-do not found.", 404);
  const b = await req.json().catch(() => ({}));
  if (!(await tickTodo(me, id, b.done !== false))) bad("To-do not found.", 404);
  return json({ ok: true });
});

export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireStaff();
  const { id } = await ctx.params;
  if (!ID.test(id)) bad("To-do not found.", 404);
  await deleteTodo(me, id);
  return json({ ok: true });
});
