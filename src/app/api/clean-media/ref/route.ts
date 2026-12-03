import { handle, bad } from "@/lib/http";
import { cleaningDb, refSigOk } from "@/lib/cleaning";

export const dynamic = "force-dynamic";

/** Serves a room's picture-perfect (Ghost Frame) photo to anyone holding its signed link (only handed to the host's team). */
export const GET = handle(async (req: Request) => {
  const q = new URL(req.url).searchParams;
  const account = q.get("a") ?? "", property = q.get("p") ?? "", section = q.get("s") ?? "", sig = q.get("sig") ?? "";
  const uuid = /^[0-9a-f-]{36}$/i;
  if (!uuid.test(account) || !uuid.test(property) || !section || !refSigOk(account, property, section, sig)) bad("Not found.", 404);
  const t = await cleaningDb(account);
  const [r] = await t<{ mime: string; data: Buffer }[]>`select mime, data from room_refs where property_id = ${property} and section = ${section}`;
  if (!r) bad("Not found.", 404);
  return new Response(new Uint8Array(r.data), { headers: { "Content-Type": r.mime, "Cache-Control": "private, max-age=604800", "Content-Security-Policy": "default-src 'none'" } });
});
