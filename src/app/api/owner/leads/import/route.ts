import { requireOwner, sameHash, sha256 } from "@/lib/auth";
import { handle, json, bad } from "@/lib/http";
import { importLeads } from "@/lib/leads";

export const dynamic = "force-dynamic";

/**
 * For the lead-gen agents: POST { leads: [...] } with "Authorization: Bearer <LEADS_API_TOKEN>" (set the token in Vercel).
 * Each lead may carry drafts: [{ kind, subject, body, compliance }]. Signed-in owner admins can use it too.
 * Leads merge by website domain, and do-not-contact businesses are never re-added.
 */
export const POST = handle(async (req: Request) => {
  const token = process.env.LEADS_API_TOKEN ?? "";
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  let by = "Lead-gen agents";
  if (!(token.length >= 24 && given && sameHash(sha256(given), sha256(token)))) by = (await requireOwner()).name;
  const b = await req.json().catch(() => ({})) as { leads?: unknown };
  if (!Array.isArray(b.leads) || !b.leads.length) bad("Send { leads: [...] }.");
  return json(await importLeads(b.leads.filter((x): x is Record<string, unknown> => !!x && typeof x === "object"), by));
});
