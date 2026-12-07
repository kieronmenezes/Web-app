"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, ago } from "@/components/client";

type Conn = { id: string; provider: string; status: string; name: string | null; avatar: string | null; since: string | null };
export type RepullStats = { listings: number; linked: number; bookings: number; blockedNights: number; closedNights: number; conversations: number; unread: number; inboxAt: string | null };
export type Status = { configured: false } | { configured: true; fromEnv: boolean; connections: Conn[]; problem: string | null; syncedAt: string | null; live: boolean; stats: RepullStats | null };
type Sync = { listings: number; added: number; linked: number; imported: number; removed: number; blocked?: number };

const SITES: [string, string][] = [["airbnb", "Airbnb"], ["booking", "Booking.com"], ["vrbo", "Vrbo"], ["plumguide", "Plum Guide"]];
const siteName = (p: string) => SITES.find(([k]) => k === p)?.[1] ?? p.replace(/(^|[-_ ])\w/g, (m) => m.toUpperCase()).replace(/[-_]/g, " ");
const summary = (r: Sync) => `${r.listings} listing${r.listings === 1 ? "" : "s"} found${r.added ? `, ${r.added} added` : ""}${r.linked ? `, ${r.linked} matched to homes you already had` : ""}. ${r.imported} reservation${r.imported === 1 ? "" : "s"} imported${r.removed ? `, ${r.removed} cancelled removed` : ""}.${r.blocked ? ` ${r.blocked} night${r.blocked === 1 ? "" : "s"} closed on the booking sites copied to your calendar.` : ""}`;

/** Connect Airbnb, Booking.com, Vrbo and more through Repull (admins only). */
export default function RepullPanel({ onChange, onStatus }: { onChange: () => void; onStatus?: (s: Status) => void }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [st, setSt] = useState<Status | null>(null);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(false);
  const back = useRef(sp.get("repull") === "back");

  const load = useCallback(() => api<Status>("/api/channels/repull").then((s) => { setSt(s); onStatus?.(s); }).catch((e) => setErr(e.message)), []); // eslint-disable-line react-hooks/exhaustive-deps
  async function act(label: string, body: Record<string, unknown>, done?: (r: never) => string) {
    setBusy(label); setErr(""); setMsg("");
    try { const r = await api<never>("/api/channels/repull", { body }); if (done) setMsg(done(r)); await load(); onChange(); return r; }
    catch (e) { setErr((e as Error).message); return null; } finally { setBusy(""); }
  }
  useEffect(() => {
    load();
    if (back.current) { // just came back from Repull's sign-in page: bring the new listings and bookings in
      back.current = false;
      router.replace(window.location.pathname, { scroll: false });
      act("sync", { action: "sync" }, (r: Sync) => `Booking site linked. ${summary(r)}`);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function connect(provider?: string) {
    const r = await act("connect" + (provider ?? ""), { action: "connect", provider }) as { url?: string } | null;
    if (r?.url) window.location.href = r.url;
  }

  if (!st) return err ? <p className="callout">{err}</p> : null;
  return (
    <section className="panel rp">
      <div className="row">
        <div className="grow">
          <h3>Airbnb, Booking.com, Vrbo and more</h3>
          <p className="muted small">Link your booking site accounts through Repull to bring in every listing and reservation, with guest names, contact details and prices. Changes arrive within moments.</p>
        </div>
        {st.configured && <span className={`pill ${st.problem ? "s-escalated" : "s-fixed"}`}>{st.problem ? "Needs attention" : "Repull connected"}</span>}
      </div>

      {!st.configured ? (
        <form className="rp-key" onSubmit={(e) => { e.preventDefault(); act("key", { action: "save-key", key }, (r: { sync?: Sync | { error: string } }) => r.sync && "listings" in r.sync ? `Repull connected. ${summary(r.sync)}` : "Repull connected. Now link your booking sites below.").then((r) => r && setKey("")); }}>
          <ol className="muted small rp-steps">
            <li>Create an account at <a href="https://repull.dev" target="_blank" rel="noopener">repull.dev</a> and copy your API key from its dashboard.</li>
            <li>Paste it here. It&apos;s stored encrypted and only used to bring in your own listings and bookings.</li>
            <li>Then press <b>Link a booking site</b> and sign in to Airbnb, Booking.com or Vrbo.</li>
          </ol>
          <label className="field"><span className="label">Repull API key</span>
            <input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste your key" required /></label>
          <button className="btn primary" disabled={!!busy || !key.trim()}>{busy === "key" ? "Checking…" : "Connect Repull"}</button>
        </form>
      ) : (<>
        {st.connections.length === 0 ? <p className="muted small">No booking sites linked yet.</p> : st.connections.map((c) => (
          <div key={c.id + c.provider} className="conn">
            {c.avatar ? <img className="rp-av" src={c.avatar} alt="" width={28} height={28} /> : <span className="rp-av" aria-hidden="true">{siteName(c.provider)[0]}</span>}
            <div className="grow" style={{ minWidth: 0 }}>
              <b>{siteName(c.provider)}</b>{" "}
              {c.status === "active" ? <span className="pill s-fixed">Linked</span> : <span className="pill s-escalated">{c.status === "error" ? "Sign in again" : "Paused"}</span>}
              <div className="muted small">{c.name ? `Account: ${c.name}` : ""}{c.since ? `${c.name ? " · " : ""}linked ${ago(c.since)}` : ""}</div>
            </div>
            {c.status !== "active" && <button className="btn small" disabled={!!busy} onClick={() => connect(c.provider)}>Sign in again</button>}
            <button className="btn small" disabled={!!busy} onClick={() => confirm(`Unlink ${siteName(c.provider)}? Its reservations stay in your calendar but stop updating.`) && act("dc" + c.provider, { action: "disconnect", provider: c.provider }, () => `${siteName(c.provider)} unlinked.`)}>Unlink</button>
          </div>
        ))}
        <div className="rp-btns">
          <button className="btn primary" disabled={!!busy} onClick={() => connect()}>{busy === "connect" ? "Opening…" : "Link a booking site"}</button>
          <button className="btn" disabled={!!busy} onClick={() => act("sync", { action: "sync" }, (r: Sync) => summary(r))}>{busy === "sync" ? "Importing…" : "Import now"}</button>
        </div>
        <p className="muted small">
          {st.syncedAt ? `Last imported ${ago(st.syncedAt)}. ` : "Not imported yet. "}
          {st.live ? "New bookings and messages arrive instantly. Everything is also checked every 10 minutes." : "Checked every 10 minutes."}
        </p>
        {st.problem && <p className="callout">{st.problem}</p>}
        {!st.fromEnv && <>
          <button className="linkish small" onClick={() => setOpen(!open)}>{open ? "Hide" : "Repull settings"}</button>
          {open && <div className="rp-btns"><button className="btn small" disabled={!!busy} onClick={() => confirm("Remove your Repull key? Linked listings and reservations stay, but stop updating.") && act("rm", { action: "remove-key" }, () => "Repull key removed.")}>Remove Repull key</button></div>}
        </>}
      </>)}
      {msg && <p className="callout ok" role="status">{msg}</p>}
      {err && <p className="callout">{err}</p>}
    </section>
  );
}
