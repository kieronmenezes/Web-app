"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import StaffGate, { type Me } from "@/components/StaffGate";
import { api, poll } from "@/components/client";
import { browserPushState, enableBrowserPush, disableBrowserPush, type BrowserPush } from "@/components/web-push";
import { isNativeApp } from "@/components/app-mode";
import PushPrompt, { IPhoneSteps } from "@/components/PushPrompt";

type Item = { id: string; kind: string; title: string; body: string; url: string; read: boolean; at: string; host: string | null };
type Pref = { key: string; label: string; app: boolean; browser: boolean; text: boolean; always: boolean };

const ICON: Record<string, string> = { guest_message: "✉️", guest_review: "⭐", channel_booking: "📅", site_booking: "🌐", whatsapp_message: "🟢", crew_message: "💬", host_message: "💬", clean_needed: "🧹", clean_update: "🧹", clean_done: "✅", daily_summary: "☀️" };
const when = (t: string) => {
  const d = new Date(t), mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return "Just now"; if (mins < 60) return `${mins} min ago`;
  if (mins < 60 * 24 && d.getDate() === new Date().getDate()) return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) + " " + d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
};

export default function NotificationsPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="col ios nt">
    <Feed />
    <Settings me={me} />
  </div></main>}</StaffGate>;
}

function Feed() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [clearedN, setClearedN] = useState(0);
  const [showCleared, setShowCleared] = useState(false);
  const [old, setOld] = useState<Item[] | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => api<{ items: Item[]; cleared: number }>("/api/notifications").then((r) => { setItems(r.items); setClearedN(r.cleared); setErr(""); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); const stop = poll(load, 20000); window.addEventListener("th:counts", load); return () => { stop(); window.removeEventListener("th:counts", load); }; }, [load]);
  useEffect(() => { if (showCleared) api<{ items: Item[] }>("/api/notifications?cleared=1").then((r) => setOld(r.items)).catch(() => setOld([])); else setOld(null); }, [showCleared, clearedN]);
  const n = items?.length ?? 0;
  // Cleared notifications leave the list straight away; the server is told in the background.
  const clear = (i: Item) => {
    setItems((x) => x?.filter((y) => y.id !== i.id) ?? null); setClearedN((c) => c + 1);
    api("/api/notifications", { body: { id: i.id } }).then(() => window.dispatchEvent(new Event("th:counts"))).catch(() => load());
  };
  const clearAll = async () => {
    setItems([]); setClearedN((c) => c + n);
    await api("/api/notifications", { body: { all: true } }).catch(() => {}); await load(); window.dispatchEvent(new Event("th:counts"));
  };
  return (<>
    <div className="nt-head">
      <div className="grow"><h1>Notifications</h1><p className="muted small">{n ? `${n} new` : "You're all caught up"}</p></div>
      {n > 0 && <button className="ios-btn ghost" onClick={clearAll}>Clear all</button>}
    </div>
    <PushPrompt />
    {err && <p className="callout">{err}</p>}
    {!items ? <p className="muted">Loading…</p> : items.length === 0 ? (
      <div className="ios-card nt-empty"><span aria-hidden="true">✓</span><b>You&apos;re all caught up</b><p className="muted small">New messages, bookings, reviews and cleans show up here. Once you open or clear one, it goes away.</p></div>
    ) : (
      <div className="ios-group nt-list">
        {items.map((i) => (
          <div key={i.id} className="nt-item new">
            <Link href={i.url} onClick={() => clear(i)} className="nt-link">
              <span className="nt-ic" aria-hidden="true">{ICON[i.kind] ?? "🔔"}</span>
              <span className="nt-main">
                <span className="nt-top"><b>{i.title}</b><small>{when(i.at)}</small></span>
                {i.body && <span className="nt-body">{i.body}</span>}
                {i.host && <span className="cl-host">{i.host}</span>}
              </span>
            </Link>
            <button className="nt-x" onClick={() => clear(i)} aria-label={`Clear: ${i.title}`} title="Clear">✕</button>
          </div>
        ))}
      </div>
    )}
    {clearedN > 0 && <button className="linkish nt-more" onClick={() => setShowCleared(!showCleared)}>{showCleared ? "Hide cleared notifications" : `See cleared notifications (${clearedN})`}</button>}
    {showCleared && (old === null ? <p className="muted small">Loading…</p> : old.length > 0 && (
      <div className="ios-group nt-list nt-old">
        {old.map((i) => (
          <Link key={i.id} href={i.url} className="nt-item nt-link">
            <span className="nt-ic" aria-hidden="true">{ICON[i.kind] ?? "🔔"}</span>
            <span className="nt-main">
              <span className="nt-top"><b>{i.title}</b><small>{when(i.at)}</small></span>
              {i.body && <span className="nt-body">{i.body}</span>}
              {i.host && <span className="cl-host">{i.host}</span>}
            </span>
          </Link>
        ))}
        <p className="muted small nt-note">Cleared notifications are kept for 30 days.</p>
      </div>
    ))}
  </>);
}

function Settings({ me }: { me: Me }) {
  const [prefs, setPrefs] = useState<Pref[] | null>(null);
  const [hasPhone, setHasPhone] = useState(true);
  const [st, setSt] = useState<BrowserPush | null>(null);
  const [saved, setSaved] = useState("");
  const native = typeof navigator !== "undefined" && isNativeApp();
  useEffect(() => {
    api<{ kinds: Pref[]; hasPhone: boolean }>("/api/notifications/prefs").then((r) => { setPrefs(r.kinds); setHasPhone(r.hasPhone); }).catch(() => {});
    browserPushState().then(setSt);
  }, []);
  async function change(k: string, patch: Partial<Pref>) {
    setPrefs((p) => p?.map((x) => (x.key === k ? { ...x, ...patch } : x)) ?? null);
    setSaved("");
    try { await api("/api/notifications/prefs", { method: "PUT", body: { [k]: patch } }); setSaved("Saved."); } catch (e) { setSaved((e as Error).message); }
  }
  const flip = (k: string, ch: "app" | "browser", v: boolean) => change(k, { [ch]: v });
  const textMode = (p: Pref) => (!p.text ? "off" : p.always ? "always" : "missed");
  if (!prefs) return null;
  return (
    <section className="ios-card nt-set" id="settings">
      <h3>How you&apos;re notified</h3>
      <p className="muted small">We send each alert to the TrustiHost phone app and to any computer you&apos;ve turned pop-ups on for. For texts, choose <b>If missed</b> to get a text only when neither of those reaches you, or <b>Always</b> to get a text every time as well.</p>
      <div className="nt-device">
        <b>This device</b>
        {native ? <span className="small">Phone notifications are handled by the TrustiHost app. Check they&apos;re allowed in your iPhone&apos;s Settings → Notifications → TrustiHost Cleaning.</span>
          : st === "on" ? <span className="small">Pop-up alerts are on. <button className="ap-link" onClick={async () => { await disableBrowserPush(); setSt("off"); }}>Turn off</button></span>
          : st === "denied" ? <span className="small">Alerts are blocked for TrustiHost on this device. On a computer, allow them in the browser&apos;s site settings (click the padlock next to the address), then reload. On an iPhone, go to Settings → Notifications → TrustiHost.</span>
          : st === "install" ? <><span className="small">To get alerts on this iPhone, add TrustiHost to your Home Screen:</span><IPhoneSteps /></>
          : st === "unsupported" ? <span className="small">This browser can&apos;t show pop-up alerts. On an iPhone, update to iOS 16.4 or later, then add TrustiHost to your Home Screen.</span>
          : st === "off" ? <span className="small">Pop-up alerts are off. <button className="ios-btn" onClick={async () => setSt(await enableBrowserPush().catch(() => "off" as const))}>Turn on</button></span> : null}
      </div>
      <div className="nt-table" role="table" aria-label="Notification choices">
        <div className="nt-row nt-th" role="row"><span role="columnheader">Tell me when…</span><span role="columnheader">Phone app</span><span role="columnheader">Browser</span><span role="columnheader">Text me</span></div>
        {prefs.map((p) => (
          <div key={p.key} className="nt-row" role="row">
            <span role="cell">{p.label}</span>
            {(["app", "browser"] as const).map((ch) => (
              <span role="cell" key={ch}><label className="nt-tog"><input type="checkbox" checked={p[ch]} onChange={(e) => flip(p.key, ch, e.target.checked)} aria-label={`${p.label}: ${ch === "app" ? "phone app" : ch}`} /><span aria-hidden="true" /></label></span>
            ))}
            <span role="cell"><select className={`nt-text ${textMode(p)}`} value={textMode(p)} aria-label={`${p.label}: text me`}
              onChange={(e) => change(p.key, e.target.value === "off" ? { text: false, always: false } : { text: true, always: e.target.value === "always" })}>
              <option value="off">Off</option><option value="missed">If missed</option><option value="always">Always</option>
            </select></span>
          </div>
        ))}
      </div>
      {!hasPhone && <p className="callout small">Add your mobile number in {me.cleaning_only ? <Link href="/cleaning/account">My account</Link> : <Link href="/staff/team">Team</Link>} to get texts.</p>}
      {saved && <p className="muted small" role="status">{saved}</p>}
    </section>
  );
}
