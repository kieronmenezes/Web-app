import { currentStaff } from "@/lib/auth";
import { logError } from "@/lib/errlog";

export const dynamic = "force-dynamic";

/** The browser reports an error the person saw on screen (or a page crash). Logged for the TrustiHost owner. */
export async function POST(req: Request) {
  try {
    const b = await req.json().catch(() => ({})) as { message?: unknown; page?: unknown; status?: unknown; kind?: unknown };
    if (typeof b.message !== "string" || !b.message.trim()) return new Response(null, { status: 204 });
    const me = await currentStaff().catch(() => null);
    await logError({ accountId: me?.account_id ?? null, accountName: me?.account_name ?? (me ? null : "Website visitor"), person: me?.name ?? null,
      page: typeof b.page === "string" ? b.page : "", message: b.message, status: typeof b.status === "number" ? b.status : null, source: b.kind === "crash" ? "browser" : "screen" });
  } catch { /* never fail */ }
  return new Response(null, { status: 204 });
}
