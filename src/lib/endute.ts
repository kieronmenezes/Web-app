/**
 * Endute Connect (https://endute.com/connect): read-only bank data for the site owner's own accounts.
 * Endute's terms allow personal use only, so it is offered to the owner account alone, never to other hosts.
 * Link your banks in the Endute app, create an API key (starts edk_) and set ENDUTE_API_KEY in Vercel.
 */

const BASE = () => (process.env.ENDUTE_API_BASE || "https://api.endute.com/v1").replace(/\/$/, "");
const key = () => (process.env.ENDUTE_API_KEY || "").trim();

export const enduteReady = () => key().startsWith("edk_");
export function enduteSetupProblem(): string | null {
  if (!key()) return "ENDUTE_API_KEY isn't set.";
  if (!enduteReady()) return "ENDUTE_API_KEY doesn't look like an Endute key. It should start with edk_.";
  return null;
}
/** Sandbox (test) data is skipped unless ENDUTE_ALLOW_SANDBOX=1, so it can't mark real bills paid. */
const allowSandbox = () => process.env.ENDUTE_ALLOW_SANDBOX === "1";

export class EnduteError extends Error { constructor(public status: number, message: string) { super(message); } }

async function call<T>(pathOrUrl: string): Promise<T> {
  // "next" links are absolute; keep them on HTTPS so the key is never sent in the clear.
  const url = /^https?:\/\//.test(pathOrUrl) ? pathOrUrl.replace(/^http:\/\//, "https://") : BASE() + pathOrUrl.replace(/^\/v1/, "");
  let res: Response;
  try {
    res = await fetch(url, { headers: { authorization: `Bearer ${key()}`, accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new EnduteError(502, "Couldn't reach Endute. Please try again.");
  }
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new EnduteError(res.status, "Endute didn't accept the API key. Check ENDUTE_API_KEY in Vercel.");
    if (res.status === 429) throw new EnduteError(429, "Endute asked us to slow down. We'll try again later.");
    const d = (data ?? {}) as { detail?: unknown; message?: string; error?: string };
    const msg = typeof d.detail === "string" ? d.detail : d.message || d.error || "";
    console.error("Endute", url, res.status, text.slice(0, 500));
    throw new EnduteError(res.status, msg ? `Endute said: ${String(msg).slice(0, 200)}` : `Endute returned an error (${res.status}).`);
  }
  return data as T;
}

export type EnduteAccount = { id: string; institution?: string | null; name?: string | null; masked_identifier?: string | null; currency?: string | null; status?: string | null; sandbox?: boolean };
export type EnduteTx = {
  id: string; booking_date?: string | null; value_date?: string | null; amount: string; currency?: string | null; description?: string | null;
  counterparty?: string | null; pending?: boolean; sandbox?: boolean; enrichment?: { merchant_name?: string | null; brand_domain?: string | null } | null;
  mandate_id?: string | null; bank_transaction_code?: string | null; proprietary_bank_transaction_code?: string | null;
};

export async function enduteAccounts(): Promise<EnduteAccount[]> {
  const r = await call<EnduteAccount[] | { results?: EnduteAccount[] }>("/accounts");
  const list = Array.isArray(r) ? r : r?.results ?? [];
  return list.filter((a) => a?.id && (allowSandbox() || !a.sandbox));
}

const MAX_PAGES = 20;
/** Booked transactions on one account since `from` (YYYY-MM-DD), newest first. */
export async function enduteTransactions(accountId: string, from: string): Promise<EnduteTx[]> {
  const out: EnduteTx[] = [];
  let next: string | null = `/accounts/${encodeURIComponent(accountId)}/transactions?from=${from}`;
  for (let page = 0; next && page < MAX_PAGES; page++) {
    const r: { results?: EnduteTx[]; next?: string | null } = await call(next);
    for (const x of r.results ?? []) if (!x.pending && (allowSandbox() || !x.sandbox)) out.push(x);
    next = r.next || null;
  }
  return out;
}
