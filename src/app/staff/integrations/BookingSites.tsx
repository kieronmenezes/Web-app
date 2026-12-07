"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, ago } from "@/components/client";

type Conn = { id: string; provider: string; status: string; name: string | null; avatar: string | null; since: string | null };
export type SiteStats = { listings: number; linked: number; bookings: number; blockedNights: number; closedNights: number; conversations: number; unread: number; inboxAt: string | null };
type Owner = { keySaved: boolean; fromEnv: boolean } | null;
export type Status =
  | { configured: false; available: boolean; owner: Owner }
  | { configured: true; available: true; owner: Owner; connections: Conn[]; problem: string | null; syncedAt: string | null; live: boolean; stats: SiteStats | null };
type Sync = { listings: number; added: number; linked: number; imported: number; removed: number; blocked?: number };

const SITES: { key: string; name: string; color: string; text: string }[] = [
  { key: "airbnb", name: "Airbnb", color: "#e0565b", text: "Listings, photos, bookings, calendar and guest messages." },
  { key: "booking", name: "Booking.com", color: "#2f5fb3", text: "Bookings, calendar and guest messages." },
  { key: "vrbo", name: "Vrbo", color: "#2b6cb0", text: "Bookings, calendar and guest messages." },
  { key: "plumguide", name: "Plum Guide", color: "#4b3f72", text: "Bookings and calendar." },
];
const siteName = (p: string) => SITES.find((s) => s.key === p)?.name ?? p.replace(/(^|[-_ ])\w/g, (m) => m.toUpperCase()).replace(/[-_]/g, " ");
const summary = (r: Sync) => `${r.listings} listing${r.listings === 1 ? "" : "s"} found${r.added ? `, ${r.added} added` : ""}${r.linked ? `, ${r.linked} matched to homes you already had` : ""}. ${r.imported} booking${r.imported === 1 ? "" : "s"} imported${r.removed ? `, ${r.removed} cancelled removed` : ""}.${r.blocked ? ` ${r.blocked} night${r.blocked === 1 ? "" : "s"} closed on the booking sites copied to your calendar.` : ""}`;
const RETURN = "sites";

/** Connect Airbnb, Booking.com, Vrbo and Plum Guide (admins). */
export default function BookingSites({ onChange, onStatus }: { onChange: () => void; onStatus?: (s: Status) => void }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [st, setSt] = useState<Status | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const back = useRef(sp.get(RETURN) === "back" ? sp.get("status") || "connected" : "");

  const load = useCallback(() => api<Status>("/api/channels/sites").then((s) => { setSt(s); onStatus?.(s); }).catch((e) => setErr(e.message)), []); // eslint-disable-line react-hooks/exhaustive-deps
  async function act(label: string, body: Record<string, unknown>, done?: (r: never) => string) {
    setBusy(label); setErr(""); setMsg("");
    try { const r = await api<never>("/api/channels/sites", { body }); if (done) setMsg(done(r)); await load(); onChange(); return r; }
    catch (e) { setErr((e as Error).message); return null; } finally { setBusy(""); }
  }
  useEffect(() => {
    load();
    const how = back.current;
    if (!how) return;
    back.current = "";
    router.replace(window.location.pathname, { scroll: false });
    if (how === "cancelled" || how === "expired") setMsg("Connection cancelled. Nothing was changed.");
    else if (how === "error") setErr("The booking site couldn't be connected. Please try again.");
    else act("sync", { action: "sync" }, (r: Sync) => `Booking site connected. ${summary(r)}`); // connected or pending: bring everything in
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function connect(provider: string) {
    const r = await act("connect" + provider, { action: "connect", provider }) as { url?: string } | null;
    if (r?.url) window.location.href = r.url;
  }

  if (!st) return err ? <p className="callout">{err}</p> : null;
  const conns = st.configured ? st.connections : [];
  return (
    <section className="panel rp">
      <div className="row">
        <div className="grow">
          <h3>Your accounts</h3>
          <p className="muted small">Connect the sites you list on. Listings, bookings, blocked dates and guest messages come into TrustiHost, and dates booked here are closed on every site.</p>
        </div>
        {st.configured && <span className={`pill ${st.problem ? "s-escalated" : "s-fixed"}`}>{st.problem ? "Needs attention" : "Syncing"}</span>}
      </div>

      {!st.available ? (
        <p className="callout">Booking-site connections aren&apos;t switched on for TrustiHost yet. Please contact TrustiHost support.</p>
      ) : (<>
        <div className="bs-list">
          {SITES.map((site) => {
            const c = conns.find((x) => x.provider === site.key || x.provider.startsWith(site.key + "_"));
            const ok = c?.status === "active";
            return (
              <div key={site.key} className="conn bs-site">
                <span className="bs-logo" style={{ background: site.color }} aria-hidden="true">{site.name[0]}</span>
                <div className="grow" style={{ minWidth: 0 }}>
                  <b>{site.name}</b>{" "}
                  {c && (ok ? <span className="pill s-fixed">Connected</span> : <span className="pill s-escalated">{c.status === "pending" ? "Finishing" : "Sign in again"}</span>)}
                  <div className="muted small">{c ? `${c.name ? `${c.name} · ` : ""}${c.since ? `connected ${ago(c.since)}` : ""}` : site.text}</div>
                </div>
                {!c && <button className="btn small primary" disabled={!!busy} onClick={() => connect(site.key)}>{busy === "connect" + site.key ? "Opening…" : "Connect"}</button>}
                {c && !ok && <button className="btn small" disabled={!!busy} onClick={() => connect(site.key)}>Sign in again</button>}
                {c && <button className="btn small" disabled={!!busy} onClick={() => confirm(`Disconnect ${site.name}? Its bookings stay in your calendar but stop updating.`) && act("dc" + c.provider, { action: "disconnect", provider: c.provider }, () => `${site.name} disconnected.`)}>Disconnect</button>}
              </div>
            );
          })}
          {conns.filter((c) => !SITES.some((s) => c.provider === s.key || c.provider.startsWith(s.key + "_"))).map((c) => (
            <div key={c.id + c.provider} className="conn bs-site">
              <span className="bs-logo" aria-hidden="true">{siteName(c.provider)[0]}</span>
              <div className="grow"><b>{siteName(c.provider)}</b> <span className={`pill ${c.status === "active" ? "s-fixed" : "s-escalated"}`}>{c.status === "active" ? "Connected" : "Sign in again"}</span></div>
              <button className="btn small" disabled={!!busy} onClick={() => confirm(`Disconnect ${siteName(c.provider)}?`) && act("dc" + c.provider, { action: "disconnect", provider: c.provider }, () => "Disconnected.")}>Disconnect</button>
            </div>
          ))}
        </div>
        {st.configured && <>
          <div className="rp-btns"><button className="btn" disabled={!!busy} onClick={() => act("sync", { action: "sync" }, (r: Sync) => summary(r))}>{busy === "sync" ? "Importing…" : "Import now"}</button></div>
          <p className="muted small">
            {st.syncedAt ? `Last imported ${ago(st.syncedAt)}. ` : "Not imported yet. "}
            {st.live ? "New bookings and messages arrive instantly. Everything is also checked every 10 minutes." : "Checked every 10 minutes."}
          </p>
          {st.problem && <p className="callout">{st.problem}</p>}
        </>}
      </>)}
      {st.owner && <PlatformKey owner={st.owner} busy={busy} act={act} />}
      {msg && <p className="callout ok" role="status">{msg}</p>}
      {err && <p className="callout">{err}</p>}
    </section>
  );
}

/** TrustiHost's own account only: the platform key every host's connection runs on. */
function PlatformKey({ owner, busy, act }: { owner: NonNullable<Owner>; busy: string; act: (label: string, body: Record<string, unknown>, done?: (r: never) => string) => Promise<unknown> }) {
  const [open, setOpen] = useState(!owner.keySaved && !owner.fromEnv);
  const [key, setKey] = useState("");
  return (<>
    <button className="linkish small" onClick={() => setOpen(!open)}>{open ? "Hide platform settings" : "Platform settings (TrustiHost only)"}</button>
    {open && <div className="rp-key">
      <p className="muted small" style={{ margin: 0 }}>Only TrustiHost&apos;s own account sees this. Hosts connect their sites with the buttons above and never see the provider or this key.</p>
      {owner.fromEnv ? <p className="small" style={{ margin: 0 }}>The Repull key is set in the server settings (REPULL_API_KEY).</p>
        : owner.keySaved ? <div className="rp-btns"><span className="small">A Repull key is saved.</span><button className="btn small" disabled={!!busy} onClick={() => confirm("Remove the Repull key? Every host's booking sites stop updating until a key is added again.") && act("rm", { action: "remove-key" }, () => "Key removed.")}>Remove key</button></div>
        : <form className="rp-key" onSubmit={(e) => { e.preventDefault(); act("key", { action: "save-key", key }, () => "Key saved. Hosts can now connect their booking sites.").then((r) => r && setKey("")); }}>
            <label className="field"><span className="label">Repull API key</span>
              <input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste the key" required /></label>
            <button className="btn primary" disabled={!!busy || !key.trim()}>{busy === "key" ? "Checking…" : "Save key"}</button>
          </form>}
    </div>}
  </>);
}
