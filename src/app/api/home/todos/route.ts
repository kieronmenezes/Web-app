import { requireStaff } from "@/lib/auth";
import { handle, json, bad, str } from "@/lib/http";
import { addTodo } from "@/lib/home";

export const dynamic = "force-dynamic";

/** Add a to-do to Home. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff();
  const b = await req.json().catch(() => ({}));
  const title = str(b.title, 140, "To-do");
  const due = typeof b.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.due) ? b.due : null;
  if (!title.trim()) bad("Type what needs doing.", 400);
  try { return json({ id: await addTodo(me, title.trim(), due) }, 201); }
  catch (e) { bad((e as Error).message, 400); }
});
