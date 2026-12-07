import { requireStaff } from "@/lib/auth";
import { handle, json } from "@/lib/http";
import { clearedCount, listFor, markRead } from "@/lib/notifications";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** The bell: recent notifications for this person (every host, for a cleaner who works for several). */
export const GET = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true, maintenance: true, allowInactive: true });
  const ids = me.links?.length ? me.links : [me.id];
  const cleared = new URL(req.url).searchParams.get("cleared") === "1";
  const rows = await listFor(ids, { cleared });
  const s = await db();
  const hosts = new Map((await s<{ id: string; name: string }[]>`select t.id, a.name from technicians t join accounts a on a.id = t.account_id where t.id = any(${ids})`).map((r) => [r.id, r.name]));
  return json({
    items: rows.map((r) => {
      // Links for another host's login carry ?as= so opening them moves the cleaner to that host.
      let url = r.url || "/";
      if (r.staff_id !== me.id && !/[?&]as=/.test(url)) url += (url.includes("?") ? "&" : "?") + `as=${r.staff_id}`;
      return { id: r.id, kind: r.kind, title: r.title, body: r.body, url, read: !!r.read_at, at: r.created_at.toISOString(), host: ids.length > 1 ? hosts.get(r.staff_id) ?? null : null };
    }),
    cleared: cleared ? rows.length : await clearedCount(ids),
  });
});

/** Clear one ({id}) or everything ({all: true}). Cleared notifications leave the list. */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(false, { cleaning: true, maintenance: true, allowInactive: true });
  const b = await req.json().catch(() => ({}));
  const ids = me.links?.length ? me.links : [me.id];
  await markRead(ids, b.all === true ? { all: true } : { id: typeof b.id === "string" ? b.id : "" });
  return json({ ok: true });
});
