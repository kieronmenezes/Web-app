import { db } from "@/lib/db";
import { handle, json } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Public list of active properties for the "where are you staying?" picker. */
export const GET = handle(async () => {
  const s = await db();
  const rows = await s`select name, slug, city from properties where active order by name`;
  return json({ properties: rows });
});
