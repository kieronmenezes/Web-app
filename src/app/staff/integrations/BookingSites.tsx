"use client";
import { confirmBox } from "@/lib/dialog";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, ago } from "@/components/client";
import { useNativeApp } from "@/components/app-mode";

type Conn = { id: string; provider: string; status: string; name: string | null; avatar: string | null; since: string | null };
export type SiteStats = { listings: number; linked: number; bookings: number; blockedNights: number; closedNights: number; conversations: number; unread: number; inboxAt: string | null };
type Owner = { keySaved: boolean; fromEnv: boolean; platform?: boolean } | null;
export type Status =
  | { configured: false; available: boolean; owner: Owner; canConnect?: boolean }
  | { configured: true; available: true; owner: Owner; canConnect?: boolean; connections: Conn[]; problem: string | null; syncedAt: string | null; pushCalendar: boolean; live: boolean; stats: SiteStats | null };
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
  const native = useNativeApp();
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const back = useRef(sp.get(RETURN) === "back" ? sp.get("status") || "connected" : "");

  // Try twice: a phone waking up or switching networks can drop the first request ("Load failed").
  const load = useCallback(() => {
    const get = () => api<Status>("/api/channels/sites");
    return get().catch(() => new Promise((r) => setTimeout(r, 1500)).then(get))
      .then((s) => { setSt(s); setErr(""); onStatus?.(s); })
      .catch((e) => setErr(/load failed|failed to fetch|network/i.test(e.message) ? "Couldn't reach your booking sites just now. Pull down to refresh, or try again in a minute." : e.message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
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
    else act("sync", { action: "sync" }, (r: Sync) => `Booking site connected. Your listings, including any new ones, are coming in. ${summary(r)}`); // connected or pending: bring everything in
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

      {st.canConnect === false && <p className="callout">Airbnb, Booking.com and Vrbo can be connected once your subscription is paid. {native ? "Manage your subscription on the TrustiHost website." : <a href="/staff/billing">Go to Billing</a>} to start it, then come back here.{st.configured && conns.length ? " Your connected listings are paused until then." : ""}</p>}
      {!st.available ? (
        <p className="callout">{st.owner ? "The Connect buttons for Airbnb, Booking.com and Vrbo aren't switched on yet. Add the Repull key in Owner settings below." : "Connecting Airbnb, Booking.com and Vrbo isn't available just yet. We'll let you know as soon as it is."}</p>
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
                {!c && <button className="btn small primary" disabled={!!busy || st.canConnect === false} onClick={() => connect(site.key)}>{busy === "connect" + site.key ? "Opening…" : "Connect"}</button>}
                {c && !ok && <button className="btn small" disabled={!!busy} onClick={() => connect(site.key)}>Sign in again</button>}
                {c && ok && <button className="btn small" disabled={!!busy} onClick={() => connect(site.key)} title={`Sign in to ${site.name} again: every listing on your ${site.name} account, including new ones, comes into TrustiHost.`}>{busy === "connect" + site.key ? "Opening…" : "Bring in new listings"}</button>}
                {c && <button className="btn small" disabled={!!busy} onClick={async () => (await confirmBox(`Disconnect ${site.name}? Its bookings stay in your calendar but stop updating.`)) && act("dc" + c.provider, { action: "disconnect", provider: c.provider }, () => `${site.name} disconnected.`)}>Disconnect</button>}
              </div>
            );
          })}
          {conns.filter((c) => !SITES.some((s) => c.provider === s.key || c.provider.startsWith(s.key + "_"))).map((c) => (
            <div key={c.id + c.provider} className="conn bs-site">
              <span className="bs-logo" aria-hidden="true">{siteName(c.provider)[0]}</span>
              <div className="grow"><b>{siteName(c.provider)}</b> <span className={`pill ${c.status === "active" ? "s-fixed" : "s-escalated"}`}>{c.status === "active" ? "Connected" : "Sign in again"}</span></div>
              <button className="btn small" disabled={!!busy} onClick={async () => (await confirmBox(`Disconnect ${siteName(c.provider)}?`)) && act("dc" + c.provider, { action: "disconnect", provider: c.provider }, () => "Disconnected.")}>Disconnect</button>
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
          <details className="bs-rules">
            <summary><b>Sync settings</b></summary>
            <b className="small">Your listing settings stay as you set them</b>
            <p className="muted small">TrustiHost never changes instant book or request to book, minimum stays, prices, house rules or descriptions on Airbnb, Booking.com or Vrbo. Change those on the booking site yourself.</p>
            <label className="bs-toggle">
              <input type="checkbox" checked={st.pushCalendar} disabled={!!busy} onChange={async (e) => {
                const on = e.target.checked;
                if (!on && !(await confirmBox("Stop TrustiHost closing dates on the booking sites?\n\nBookings made in TrustiHost (direct bookings and blocks) will no longer close those dates on Airbnb, Booking.com or Vrbo, so you'll need to block them yourself to avoid double bookings."))) return;
                act("push", { action: "push-calendar", on }, () => on ? "TrustiHost will close booked dates on the booking sites again." : "TrustiHost now only reads from the booking sites. It won't change anything there.");
              }} />
              <span><b>Close booked dates on the booking sites</b><span className="muted small">{st.pushCalendar ? "On: when a stay is booked or blocked in TrustiHost, those nights are closed on your other sites. This is the only change TrustiHost makes there." : "Off: TrustiHost only reads from the booking sites and changes nothing on them."}</span></span>
            </label>
          </details>
        </>}
      </>)}
      {st.owner?.platform && <details className="ig-owner"><summary><b>Owner settings</b><span className="muted small">Only you see this</span></summary><RepullKey owner={st.owner} busy={busy} act={act} /></details>}
      {msg && <p className="callout ok" role="status">{msg}</p>}
      {err && <p className="callout">{err}</p>}
    </section>
  );
}

/** The Repull API key: paste it, TrustiHost checks it and imports listings, bookings, calendar and messages. */
function RepullKey({ owner, busy, act }: { owner: NonNullable<Owner>; busy: string; act: (label: string, body: Record<string, unknown>, done?: (r: never) => string) => Promise<unknown> }) {
  const [key, setKey] = useState("");
  const [replace, setReplace] = useState(false);
  const saved = (r: { sync?: Sync | { error: string } }) => !r.sync ? "Key saved."
    : "error" in r.sync ? `Key saved, but the first import didn't finish: ${r.sync.error}` : `Key saved and data pulled from Repull. ${summary(r.sync)}`;
  const form = (
    <form className="rk-form" onSubmit={(e) => { e.preventDefault(); act("key", { action: "save-key", key }, saved as (r: never) => string).then((r) => { if (r) { setKey(""); setReplace(false); } }); }}>
      <input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder="Paste your Repull API key" aria-label="Repull API key" required />
      <button className="mx-fix" disabled={!!busy || key.trim().length < 12}>{busy === "key" ? "Checking and importing…" : "Save key & pull data"}</button>
      {replace && <button type="button" className="btn" onClick={() => { setReplace(false); setKey(""); }}>Cancel</button>}
    </form>
  );
  return (
    <div className="rk" id="repull-key">
      <div className="rk-head">
        <span className="rk-logo" aria-hidden="true">R</span>
        <div className="grow">
          <b>Repull API key</b>
          <p className="muted small">{owner.platform ? "TrustiHost's platform key. Every host's booking-site connection runs on it." : "Use your own Repull account: paste its API key and TrustiHost pulls in your listings, bookings, calendar and guest messages."} Find the key in your Repull dashboard under API keys. It&apos;s checked, then stored encrypted.</p>
        </div>
        {(owner.keySaved || owner.fromEnv) && <span className="pill s-fixed">Key active</span>}
      </div>
      {owner.fromEnv && !owner.keySaved ? <p className="small" style={{ margin: 0 }}>The key is set in the server settings (REPULL_API_KEY). Paste one here to use a different key instead.</p> : null}
      {owner.keySaved && !replace ? (
        <div className="rp-btns">
          <button className="mx-fix" disabled={!!busy} onClick={() => act("sync", { action: "sync" }, (r: Sync) => `Pulled from Repull. ${summary(r)}`)}>{busy === "sync" ? "Pulling…" : "Pull data now"}</button>
          <button className="btn" disabled={!!busy} onClick={() => setReplace(true)}>Replace key</button>
          <button className="btn" style={{ color: "var(--red)" }} disabled={!!busy} onClick={async () => (await confirmBox(owner.platform ? "Remove the Repull key? Every host's booking sites stop updating until a key is added again." : "Remove your Repull key? Your bookings stay in the calendar but stop updating.")) && act("rm", { action: "remove-key" }, () => "Repull key removed.")}>Remove key</button>
        </div>
      ) : form}
    </div>
  );
}
