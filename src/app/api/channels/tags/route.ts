import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { handle, json, bad } from "@/lib/http";

export const dynamic = "force-dynamic";

const clean = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, 40) : "");

/**
 * Listing tags (e.g. "Great Noli", "Kensington Road") for filtering the Calendar.
 * { tag, propertyIds } — these listings get the tag, the account's other listings lose it.
 * { tag, rename } — renames the tag everywhere. { tag, remove: true } — deletes it everywhere.
 */
export const POST = handle(async (req: Request) => {
  const me = await requireStaff(true);
  const b = await req.json().catch(() => ({}));
  const tag = clean(b.tag);
  if (!tag) bad("Give the tag a name.");
  const s = await db();
  if (b.remove === true) {
    await s`update properties set tags = array_remove(tags, ${tag}) where account_id = ${me.account_id} and ${tag} = any(tags)`;
    return json({ ok: true });
  }
  if (b.rename !== undefined) {
    const to = clean(b.rename);
    if (!to) bad("Give the tag a name.");
    await s`update properties set tags = array_append(array_remove(array_remove(tags, ${tag}), ${to}), ${to}) where account_id = ${me.account_id} and ${tag} = any(tags)`;
    return json({ ok: true });
  }
  const ids: string[] = Array.isArray(b.propertyIds) ? b.propertyIds.filter((x: unknown): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x)).slice(0, 1000) : [];
  await s`update properties set tags = array_remove(tags, ${tag}) where account_id = ${me.account_id} and ${tag} = any(tags) and not (id = any(${ids}))`;
  if (ids.length) await s`update properties set tags = array_append(tags, ${tag}) where account_id = ${me.account_id} and id = any(${ids}) and not (${tag} = any(tags))`;
  return json({ ok: true });
});
