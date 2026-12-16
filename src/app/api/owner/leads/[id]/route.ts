import { requireOwner } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { addEvent, deleteLead, getLead, markDraftSent, updateLead } from "@/lib/leads";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const uuid = (v: unknown) => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

/** One lead with its drafts and timeline. */
export const GET = handle(async (_req: Request, { params }: Ctx) => {
  await requireOwner();
  const { id } = await params;
  if (!uuid(id)) bad("Not found.", 404);
  return json(await getLead(id));
});

/** Change fields; { note } adds a note to the timeline; { sentDraft: id } records that a draft was sent. */
export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  const me = await requireOwner();
  const { id } = await params;
  if (!uuid(id)) bad("Not found.", 404);
  const b = await req.json().catch(() => ({})) as Record<string, unknown>;
  const { note, sentDraft, ...fields } = b;
  if (uuid(sentDraft)) await markDraftSent(id, sentDraft as string, me.name);
  if (Object.keys(fields).length) await updateLead(id, fields, me.name);
  if (typeof note === "string" && note.trim()) await addEvent(id, "note", note.trim(), me.name);
  return json(await getLead(id));
});

export const DELETE = handle(async (_req: Request, { params }: Ctx) => {
  await requireOwner();
  const { id } = await params;
  if (!uuid(id)) bad("Not found.", 404);
  await deleteLead(id);
  return json({ ok: true });
});
