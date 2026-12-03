import { requireStaff } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { withApp } from "@/lib/push";
import { hostsOf, markRead as markNotes } from "@/lib/notifications";
import { cleanerInbox, crewDb, crewOf, isHostSide, markRead, sendCrewMessage, threadOf } from "@/lib/crew-messages";

export const dynamic = "force-dynamic";
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic"];

/**
 * Host side: every cleaner's conversation (?c=<cleaner id> opens one and marks it read).
 * Cleaner side: their conversation with the host team.
 */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true });
  const c = new URL(req.url).searchParams.get("c");
  if (!isHostSide(me)) {
    const messages = await threadOf(me.account_id, me.id);
    if (new URL(req.url).searchParams.get("read") !== "0") { await markRead(me.account_id, me.id, true); await markNotes([me.id], { urlPrefix: "/cleaning/messages" }); }
    return json({ side: "cleaner", host: me.account_name, me: me.id, messages, hosts: me.links?.length ? await cleanerInbox(me) : [] });
  }
  const crew = (await crewOf(me.account_id)).filter((p) => p.id !== me.id);
  const t = await crewDb(me.account_id);
  const last = await t<{ cleaner_id: string; body: string; has_photo: boolean; from_cleaner: boolean; created_at: Date }[]>`
    select distinct on (cleaner_id) cleaner_id, body, photo is not null as has_photo, from_cleaner, created_at from crew_messages order by cleaner_id, created_at desc`;
  const unread = await t<{ cleaner_id: string; n: number }[]>`select cleaner_id, count(*)::int as n from crew_messages where from_cleaner and read_at is null group by cleaner_id`;
  const apps = await withApp(crew.map((p) => p.id)).catch(() => new Set<string>());
  const threads = crew.map((p) => {
    const l = last.find((x) => x.cleaner_id === p.id);
    return { cleaner: { id: p.id, name: p.name, phone: p.phone, app: apps.has(p.id) }, unread: unread.find((u) => u.cleaner_id === p.id)?.n ?? 0,
      last: l ? { body: l.body || (l.has_photo ? "Photo" : ""), fromCleaner: l.from_cleaner, at: l.created_at.toISOString() } : null };
  }).sort((a, b) => (b.last?.at ?? "").localeCompare(a.last?.at ?? "") || a.cleaner.name.localeCompare(b.cleaner.name));
  let messages = null;
  if (c) {
    if (!crew.some((p) => p.id === c)) bad("That cleaner isn't on your team.", 404);
    messages = await threadOf(me.account_id, c);
    await markRead(me.account_id, c, false);
    await markNotes(await hostsOf(me.account_id), { urlPrefix: `/cleaning/messages?c=${c}` });
  }
  return json({ side: "host", threads, messages });
});

/** Send a message, as JSON ({cleanerId, body, cleanId}) or as a form with an optional photo. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true });
  let cleanerId = "", body = "", cleanId: string | null = null, photo: { data: Buffer; type: string } | null = null;
  if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const f = await req.formData().catch(() => null);
    if (!f) bad("Couldn't read that message.");
    cleanerId = String(f!.get("cleanerId") ?? ""); body = String(f!.get("body") ?? ""); cleanId = (f!.get("cleanId") as string) || null;
    const file = f!.get("photo");
    if (file instanceof File && file.size) {
      if (!TYPES.includes(file.type)) bad("Send a JPG, PNG or WebP photo.");
      if (file.size > 4 * 1024 * 1024) bad("That photo is too big. Send one under 4 MB.");
      photo = { data: Buffer.from(await file.arrayBuffer()), type: file.type };
    }
  } else {
    const b = await req.json().catch(() => ({}));
    cleanerId = String(b.cleanerId ?? ""); body = String(b.body ?? ""); cleanId = typeof b.cleanId === "string" ? b.cleanId : null;
  }
  if (!isHostSide(me)) cleanerId = me.id;
  if (!/^[0-9a-f-]{36}$/i.test(cleanerId)) bad("Choose who to message.");
  if (cleanId && !/^[0-9a-f-]{36}$/i.test(cleanId)) cleanId = null;
  const id = await sendCrewMessage(me, { cleanerId, body, cleanId, photo });
  return json({ id }, 201);
});
