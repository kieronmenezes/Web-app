import { currentStaff } from "@/lib/auth";
import { logError } from "@/lib/errlog";

export const dynamic = "force-dynamic";

/* Signed-out visitors can report too, but only a few times per address, so nobody can flood the Errors page. */
const hits = new Map<string, number[]>();
function tooMany(ip: string) {
  const now = Date.now(), recent = (hits.get(ip) ?? []).filter((t) => now - t < 10 * 60_000);
  recent.push(now); hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > 10;
}

/** The browser reports an error the person saw on screen (or a page crash). Logged for the TrustiHost owner. */
export async function POST(req: Request) {
  try {
    const b = await req.json().catch(() => ({})) as { message?: unknown; page?: unknown; status?: unknown; kind?: unknown };
    if (typeof b.message !== "string" || !b.message.trim()) return new Response(null, { status: 204 });
    const me = await currentStaff().catch(() => null);
    if (!me && tooMany((req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "?")) return new Response(null, { status: 204 });
    if (!me && b.message.length > 600) return new Response(null, { status: 204 });
    await logError({ accountId: me?.account_id ?? null, accountName: me?.account_name ?? (me ? null : "Website visitor"), person: me?.name ?? null,
      page: typeof b.page === "string" ? b.page : "", message: b.message, status: typeof b.status === "number" ? b.status : null, source: b.kind === "crash" ? "browser" : "screen" });
  } catch { /* never fail */ }
  return new Response(null, { status: 204 });
}
