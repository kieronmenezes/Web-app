"use client";
import { confirmBox } from "@/lib/dialog";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import StaffGate from "@/components/StaffGate";
import ComingSoon from "@/components/ComingSoon";
import { api, ago, poll } from "@/components/client";
import { CopyLink, reportLink, useGuestOrigin } from "@/components/GuestLink";
import { useNativeApp } from "@/components/app-mode";
import Loader from "@/components/Loader";

type Thread = { id: string; guest_name: string; guest_picture: string | null; channel: string | null; property: string | null; check_in: string | null; check_out: string | null;
  reservation_status: string | null; guests: number | null; last_message_at: string; last_preview: string | null; last_incoming: boolean | null; unread: boolean; archived: boolean; has_draft?: boolean };
type SiteKey = "airbnb" | "booking" | "vrbo" | "direct" | "other";
type List = { threads: Thread[]; unread: number; support?: number; drafts?: number; aiDrafts?: boolean; autoArchive?: boolean; autoReply?: { on: boolean; text: string; standard: string }; checkin?: { on: boolean; text: string; at: string; standard: string; times: string[] }; sites?: Record<SiteKey, { total: number; unread: number }>; sync: { at: string | null; error: string | null; running: boolean; hookAt?: string | null } };
type Msg = { id: string; incoming: boolean; auto?: boolean; body: string; sent_at: string; comm_type: string | null; status: string | null; sender: string | null; attachments: { url: string; name?: string; type?: string }[];
  body_en?: string | null; lang?: string | null };
type Detail = {
  thread: { id: string; guest_name: string; guest_email: string | null; guest_phone: string | null; guest_picture: string | null; channel: string | null; reservation_ref: string | null;
    check_in: string | null; check_out: string | null; reservation_status: string | null; guests: number | null; archived: boolean; support?: boolean; offer: Offer | null };
  currency: string | null;
  messages: Msg[]; property: { name: string; city: string; slug: string; code: string | null } | null; issues: { id: string; ref: number; title: string; status: string }[];
  guestLang?: string | null;
  draft?: Draft | null; aiDrafts?: boolean; autoArchive?: boolean;
};
type Draft = { id: string; status: "working" | "ready" | "failed"; body: string; needs_host: boolean; missing: string[]; warnings: string[]; learned?: number };
/** "zh" → "Chinese", in English. */
function langEn(code: string | null | undefined) {
  if (!code) return "another language";
  try { return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code; } catch { return code; }
}
type Offer = { id: string; checkIn: string | null; checkOut: string | null; nights: number | null; guests: number | null; totalPrice: number | null; currency: string | null; expiresAt: string | null; sentAt: string; sentBy: string };
const CLOSED = ["declined", "cancelled", "expired"];
type Filter = "all" | "unread" | "drafts" | "stays" | "archived" | "support";

const CH: Record<string, [string, string]> = { airbnb: ["Airbnb", "#ff385c"], booking: ["Booking.com", "#1a5fd6"], vrbo: ["Vrbo", "#1c2f6b"], expedia: ["Expedia", "#e0a800"], google: ["Google", "#34a853"], direct: ["Direct", "#b8913f"], other: ["Other", "#7a6a9b"] };
const chan = (k: string | null) => CH[k ?? "other"] ?? CH.other;
/** The inbox splits into these booking sites (the same groups as the menu on the left). */
const SITES: [SiteKey, string, string][] = [["airbnb", "Airbnb", "#ff385c"], ["booking", "Booking.com", "#1a5fd6"], ["vrbo", "Vrbo", "#1c2f6b"], ["direct", "Direct bookings", "#b8913f"], ["other", "Other sites", "#7a6a9b"]];
const asSite = (v: string | null): SiteKey | null => (SITES.some(([k]) => k === v) ? (v as SiteKey) : null);
const day = (s: string) => new Date(s + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const initials = (n: string | null | undefined) => (n ?? "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "G";
/** What kind of conversation this is, from the booking behind it. */
const STATUS: Record<string, [string, string]> = {
  inquiry: ["Enquiry", "#b7791f"], request: ["Booking request", "#2b6cb0"], confirmed: ["Booking", "#1416a1"],
  cancelled: ["Cancelled", "#9b2c2c"], declined: ["Declined", "#9b2c2c"], expired: ["Request expired", "#718096"], preapproved: ["Pre-approved", "#2f855a"],
  offered: ["Offer sent", "#6a3fd2"],
};
const status = (k: string | null) => (k ? STATUS[k] ?? [k.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()), "#718096"] : null);
const isImage = (a: { url: string; type?: string }) => (a.type ?? "").startsWith("image") || /\.(jpe?g|png|gif|webp|heic)(\?|$)/i.test(a.url);
const today = () => new Date().toISOString().slice(0, 10);
function stay(t: { check_in: string | null; check_out: string | null }) {
  if (!t.check_in || !t.check_out) return null;
  const d = today();
  const label = d < t.check_in ? "Arriving" : d < t.check_out ? "Staying now" : d === t.check_out ? "Checking out today" : "Stayed";
  return { label, dates: `${day(t.check_in)} – ${day(t.check_out)}`, now: d >= t.check_in && d <= t.check_out };
}
function when(iso: string) {
  const d = new Date(iso), n = new Date();
  if (d.toDateString() === n.toDateString()) return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (n.getTime() - d.getTime() < 6 * 86400000) return d.toLocaleDateString("en-GB", { weekday: "short" });
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export default function InboxPage() {
  const [mode, setMode] = useState<"loading" | "inbox" | "soon">("loading");
  useEffect(() => { api<{ services?: { inbox?: boolean } }>("/api/staff/me").then((d) => setMode(d.services?.inbox ? "inbox" : "soon")).catch(() => setMode("soon")); }, []);
  if (mode === "soon") return <ComingSoon portal="inbox" />;
  if (mode === "loading") return <main className="wrap"><div className="col"><Loader /></div></main>;
  return <StaffGate>{(me) => <main className="wrap"><div className="wide ib-page ios uib"><Suspense fallback={<p className="muted">Loading…</p>}><Inbox meName={me.name} owner={!!me.is_owner} /></Suspense></div></main>}</StaffGate>;
}

function Inbox({ meName, owner }: { meName: string; owner: boolean }) {
  const native = useNativeApp();
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [data, setData] = useState<List | null>(null);
  const [err, setErr] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkNote, setCheckNote] = useState<string | null>(null);
  // Which booking site to show comes from the address (?site=airbnb), so the menu on the left and these tabs agree.
  const params = useSearchParams();
  const router = useRouter();
  const site = asSite(params?.get("site") ?? null);
  const siteInfo = SITES.find(([k]) => k === site);
  function pickSite(k: SiteKey | null) {
    const u = new URLSearchParams(params?.toString() ?? "");
    if (k) u.set("site", k); else u.delete("site");
    const qs = u.toString(); router.replace(`/inbox${qs ? `?${qs}` : ""}`, { scroll: false });
  }
  const load = useCallback(() => api<List>(`/api/inbox?filter=${filter}${site ? `&site=${site}` : ""}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`).then((d) => { setData(d); setErr(""); }).catch((e) => setErr(e.message)), [filter, q, site]);
  useEffect(() => { const t = setTimeout(load, q ? 200 : 0); return () => clearTimeout(t); }, [load, q]);
  useEffect(() => poll(load, 15000), [load]);
  // The first visit pulls from Repull in the background: check back shortly so conversations appear.
  // Keep the list fresh while it's open: new guest messages appear without pressing refresh.
  useEffect(() => { const h = setInterval(() => { if (document.visibilityState === "visible") load(); }, 30_000); return () => clearInterval(h); }, [load]);
  useEffect(() => { if (data?.sync.running) { const t = setTimeout(load, 4000); return () => clearTimeout(t); } }, [data, load]);
  useEffect(() => { const id = new URLSearchParams(window.location.search).get("c"); if (id) setSelected(id); }, []);
  const select = useCallback((id: string | null) => {
    setSelected(id);
    const u = new URL(window.location.href); if (id) u.searchParams.set("c", id); else u.searchParams.delete("c"); window.history.replaceState(null, "", u);
  }, []);
  async function refresh() {
    setSyncing(true); setErr("");
    try { await api("/api/inbox/sync", { body: {} }); await load(); } catch (e) { setErr((e as Error).message); } finally { setSyncing(false); }
  }
  const rows = data?.threads ?? null;
  const FILTERS: [Filter, string][] = [["all", "All"], ["unread", "Unread"], ["stays", "Staying & arriving"], ["archived", "Archived"], ...(data?.support || filter === "support" ? [["support", `Airbnb support${data?.support ? ` (${data.support})` : ""}`] as [Filter, string]] : [])];
  const [autoEdit, setAutoEdit] = useState<string | null>(null); // the instant-reply wording being edited
  async function autoSave(body: { on?: boolean; text?: string }) {
    try { await api("/api/inbox/auto-reply", { body }); await load(); setAutoEdit(null); } catch (e) { setErr((e as Error).message); }
  }
  const [ciEdit, setCiEdit] = useState<{ text: string; at: string } | null>(null); // the check-in message being edited
  async function ciSave(body: { on?: boolean; text?: string; at?: string }) {
    try { await api("/api/inbox/checkin-message", { body }); await load(); setCiEdit(null); } catch (e) { setErr((e as Error).message); }
  }
  async function archiveRow(id: string, archived: boolean) {
    // Take it out of the list straight away, then tell the server.
    setData((d) => d ? { ...d, threads: d.threads.filter((x) => x.id !== id) } : d);
    if (id === selected) select(null);
    try { await api(`/api/inbox/${id}`, { method: "PATCH", body: { archived } }); } catch (e) { setErr((e as Error).message); }
    load();
  }
  async function checkAll() {
    setChecking(true); setCheckNote(null);
    try {
      const r = await api<{ threads: number; updated: number; messages: number; failed?: number; failReason?: string; inbox: number; archived: number }>("/api/inbox/sync?full=1", { body: {} });
      await load();
      setCheckNote(`Checked ${r.threads} conversations from the booking sites and refreshed ${r.updated}${r.messages ? `, bringing in ${r.messages} new message${r.messages === 1 ? "" : "s"}` : ""}. `
        + `${r.inbox} are in your inbox and ${r.archived} in Archived.${r.failed ? ` ${r.failed} couldn't be read just now${r.failReason ? ` (${r.failReason})` : ""}; press Check all messages again in a few minutes.` : ""}`);
    } catch (e) { setErr((e as Error).message); } finally { setChecking(false); }
  }
  async function aiSwitch() {
    const on = !data?.aiDrafts;
    if (!on && !(await confirmBox("Turn off the AI reply button? Replies already written stay until you send or discard them.", { ok: "Turn off" }))) return;
    try { await api("/api/inbox/ai-drafts", { body: { on } }); await load(); } catch (e) { setErr((e as Error).message); }
  }

  return (
    <div className={`ib ux${selected ? " has-job" : ""}`}>
      <aside className="ib-list">
        <div className="ib-head">
          <div className="row" style={{ alignItems: "center" }}>
            <h1>{siteInfo ? siteInfo[1] : "Unified Inbox"}</h1>
            <button className="ux-refresh" onClick={refresh} disabled={syncing} aria-label="Get new messages" title="Get new messages">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={syncing ? "spinning" : ""}><path d="M20 11a8 8 0 0 0-14.8-4M4 4v4h4M4 13a8 8 0 0 0 14.8 4M20 20v-4h-4" /></svg>
            </button>
          </div>
          <p className="ux-src"><span className="ux-ha">{siteInfo ? `Unified Inbox · ${siteInfo[1]}` : "Airbnb · Booking.com · Vrbo · Direct"}</span>{owner ? <>{data?.sync.at ? `Updated ${ago(data.sync.at)}` : "Connecting…"}{data?.sync.error ? <b> · {data.sync.error}</b> : null}{data ? ` · Last instant update: ${data.sync.hookAt ? ago(data.sync.hookAt) : "none yet"}` : null}</> : null}</p>
          {(() => { const settings = (<>
          {data && <button type="button" className={`ib-aiswitch${data.aiDrafts ? " on" : ""}`} aria-pressed={!!data.aiDrafts} onClick={aiSwitch}
            title="Shows the ✨ AI reply button in each conversation. A reply is only written when you tap it, and nothing is sent until you approve it.">
            <span className="sw" aria-hidden="true" /> AI reply button {data.aiDrafts ? "on" : "off"}</button>}
          {data && owner && <button type="button" className="ib-check" onClick={checkAll} disabled={checking}
            title="Re-reads every conversation from Airbnb, Booking.com and Vrbo (last 45 days) so the inbox matches.">
            {checking ? <><span className="spin" aria-hidden="true" /> Checking every conversation…</> : "Check all messages"}</button>}
          {checkNote && <p className="ib-checknote" role="status">{checkNote}</p>}
          {data?.autoReply && <div className="ib-autorow">
            <button type="button" className={`ib-aiswitch${data.autoReply.on ? " on" : ""}`} aria-pressed={data.autoReply.on}
              onClick={async () => { if (data.autoReply!.on || (await confirmBox(`Turn on instant replies?\n\nEvery guest's first enquiry or booking request gets this straight away.\n\n“${data.autoReply!.text}”`, { ok: "Turn on" }))) autoSave({ on: !data.autoReply!.on }); }}
              title="Sent automatically, once, to a guest's first message on an enquiry or booking request.">
              <span className="sw" aria-hidden="true" /> Instant reply to first enquiries {data.autoReply.on ? "on" : "off"}</button>
            <button type="button" className="ib-autoedit" onClick={() => setAutoEdit(autoEdit === null ? data.autoReply!.text : null)}>{autoEdit === null ? "Edit message" : "Close"}</button>
          </div>}
          {data?.autoReply && autoEdit !== null && <div className="ib-autobox">
            <label className="small"><b>Instant reply</b> · sent once, straight away, to a guest's first enquiry or booking request
              <textarea rows={3} maxLength={1000} value={autoEdit} onChange={(e) => setAutoEdit(e.target.value)} /></label>
            <p className="muted small">{"{name}"} becomes the guest's first name and {"{listing}"} the listing's name. Guests writing in another language get it in theirs.</p>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn primary small" onClick={() => autoSave({ text: autoEdit })}>Save</button>
              <button type="button" className="btn small" onClick={() => setAutoEdit(data.autoReply!.standard)}>Use the standard message</button>
            </div>
          </div>}
          {data?.checkin && <div className="ib-autorow">
            <button type="button" className={`ib-aiswitch${data.checkin.on ? " on" : ""}`} aria-pressed={data.checkin.on}
              onClick={async () => { if (data.checkin!.on || (await confirmBox(`Turn on the check-in message?\n\nOn each guest's check-in day, from ${data.checkin!.at} UK time, they get this message with the link to report a problem to your maintenance team.\n\n“${data.checkin!.text.replace("{link}", "[repair link]")}”`, { ok: "Turn on" }))) ciSave({ on: !data.checkin!.on }); }}
              title="Sent once, on the day a confirmed guest checks in, with the link to report a problem for that listing.">
              <span className="sw" aria-hidden="true" /> Check-in message with repair link {data.checkin.on ? `on · ${data.checkin.at}` : "off"}</button>
            <button type="button" className="ib-autoedit" onClick={() => setCiEdit(ciEdit === null ? { text: data.checkin!.text, at: data.checkin!.at } : null)}>{ciEdit === null ? "Edit message" : "Close"}</button>
          </div>}
          {data?.checkin && ciEdit !== null && <div className="ib-autobox">
            <label className="small"><b>Check-in message</b> · sent once, on the guest&apos;s check-in day, to confirmed bookings
              <textarea rows={4} maxLength={1000} value={ciEdit.text} onChange={(e) => setCiEdit({ ...ciEdit, text: e.target.value })} /></label>
            <label className="small ib-ci-at">Send from
              <select value={ciEdit.at} onChange={(e) => setCiEdit({ ...ciEdit, at: e.target.value })}>{data.checkin.times.map((x) => <option key={x}>{x}</option>)}</select>
              <span className="muted">UK time, on check-in day</span></label>
            <p className="muted small">{"{link}"} becomes that listing&apos;s report-a-problem link (the same page its QR code opens), which goes straight to your maintenance team. {"{name}"} is the guest&apos;s first name and {"{listing}"} the listing&apos;s name. Guests who write in another language get it in theirs.</p>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn primary small" onClick={() => ciSave({ text: ciEdit.text, at: ciEdit.at })}>Save</button>
              <button type="button" className="btn small" onClick={() => setCiEdit({ ...ciEdit, text: data.checkin!.standard })}>Use the standard message</button>
            </div>
          </div>}
          </>); return native ? <details className="ib-appsettings"><summary>Inbox settings</summary>{settings}</details> : settings; })()}
          <div className="ios-search">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13zM15.5 15.5 20 20" /></svg>
            <input type="search" aria-label="Search conversations" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search guests, listings, messages" />
          </div>
          <div className="ib-sites" role="group" aria-label="Booking site">
            <button aria-pressed={!site} onClick={() => pickSite(null)}>All sites</button>
            {SITES.filter(([k]) => k !== "other" || site === "other" || (data?.sites?.other.total ?? 0) > 0).map(([k, label, color]) => {
              const n = data?.sites?.[k].unread ?? 0;
              return <button key={k} aria-pressed={site === k} onClick={() => pickSite(k)} style={{ ["--site" as string]: color }}>
                <i aria-hidden="true" />{label}{n ? <span className="n">{n}</span> : null}
              </button>;
            })}
          </div>
          <div className="ib-filters" role="group" aria-label="Filter">
            {FILTERS.map(([k, l]) => { const n = k === "unread" ? data?.unread : k === "drafts" ? data?.drafts : 0;
              return <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)} className={n ? "hot" : ""}>{l}{n ? <span className="n">{n}</span> : null}</button>; })}
          </div>
        </div>
        {err && <p className="callout" style={{ margin: "0 12px" }}>{err}</p>}
        {rows === null ? <p className="muted ib-empty">Loading…</p> : rows.length === 0 ? (
          <div className="ib-empty"><span className="ib-empty-ic">{data?.sync.running ? <span className="spin" /> : "✓"}</span>
            <b>{data?.sync.running ? "Bringing in your guest messages…" : q ? "No matches" : filter === "unread" ? "All caught up" : siteInfo ? `No ${siteInfo[1]} conversations` : "No conversations"}</b>
            <span className="muted small">{data?.sync.running ? "This takes a minute the first time." : q ? "Try another word." : siteInfo
              ? site === "direct" ? "Messages from guests who booked with you directly appear here." : `When guests message you on ${site === "other" ? "other booking sites, like Expedia" : siteInfo[1]}, it appears here.`
              : "New messages from Airbnb, Booking.com, Vrbo and direct bookings appear here."}</span>
            {site && !q && <button className="ap-link" onClick={() => pickSite(null)}>Show all sites</button>}</div>
        ) : (
          <div className="ib-rows" role="list">
            {rows.map((r) => {
              const [cn, cc] = chan(r.channel); const st = stay(r);
              return (
                <div key={r.id} role="listitem" className="ib-rowwrap ib-arch-wrap">
                <Swipe on={native && !(r.archived && data?.autoArchive && CLOSED.includes(r.reservation_status ?? ""))} label={r.archived ? "Unarchive" : "Archive"} onSwipe={() => archiveRow(r.id, !r.archived)}>
                <button className={`ib-row${r.unread ? " unread" : ""}`} aria-current={r.id === selected} onClick={() => select(r.id)} style={{ ["--cc" as string]: cc }}>
                  <span className="ib-av"><Avatar name={r.guest_name} pic={r.guest_picture} /><i className="ib-site" aria-hidden="true">{cn.slice(0, 1)}</i></span>
                  <span className="ib-main">
                    <span className="ib-l1"><b>{r.guest_name}</b><time>{when(r.last_message_at)}</time></span>
                    <span className="ib-l2">{r.property ?? "Listing not matched"}{st ? ` · ${st.dates}` : ""}</span>
                    <span className="ib-l3">{r.last_incoming === false ? "You: " : ""}{r.last_preview ?? ""}</span>
                    <span className="ib-l4">{r.has_draft && <span className="ios-pill ib-draftpill">✨ AI draft</span>}<span className="ios-pill" style={{ background: cc + "1f", color: `color-mix(in srgb, ${cc} 58%, #000)` }}>{cn}</span>{(() => { const k = status(r.reservation_status); return st?.now && r.reservation_status === "confirmed" ? <span className="ios-pill st-fixed">{st.label}</span> : k && <span className="ios-pill" style={{ background: k[1] + "1f", color: `color-mix(in srgb, ${k[1]} 58%, #000)` }}>{k[0]}</span>; })()}</span>
                  </span>
                  {r.unread && <span className="ib-dot" aria-label="Unread" />}
                </button></Swipe>
                {!(r.archived && data?.autoArchive && CLOSED.includes(r.reservation_status ?? "")) &&
                  <button type="button" className="ib-qarch" onClick={() => archiveRow(r.id, !r.archived)}
                    aria-label={r.archived ? `Move ${r.guest_name} back to the inbox` : `Archive ${r.guest_name}`} title={r.archived ? "Move back to inbox" : "Archive"}>
                    {r.archived
                      ? <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-3" /></svg>
                      : <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="5" rx="1" /><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4" /></svg>}
                    <span>{r.archived ? "Unarchive" : "Archive"}</span>
                  </button>}
                </div>
              );
            })}
          </div>
        )}
      </aside>
      <section className="ib-detail">
        {selected ? <Conversation key={selected} id={selected} meName={meName} onClose={() => select(null)} onChange={load} />
          : <div className="ib-none"><span className="ios-icon" style={{ background: "linear-gradient(125deg, #7a4dd8 0%, #5a35c8 40%, #3b178f 76%, #1f0c4a 100%)", width: 64, height: 64 }}><svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 13h4l2 3h4l2-3h4M5.5 5h13L21 13v6H3v-6z" /></svg></span>
            <b>Every guest message, one inbox</b><span className="muted small">Pick a conversation. Replies go straight back to the guest on Airbnb, Booking.com or Vrbo.</span></div>}
      </section>
    </div>
  );
}

/** A friendly colour for each guest's initials, always the same for the same name. */
const AV_BG = ["linear-gradient(135deg,#ff8a5c,#e2466e)", "linear-gradient(135deg,#6fd3ff,#3b82f6)", "linear-gradient(135deg,#7be495,#16a36b)", "linear-gradient(135deg,#ffd36b,#f59e0b)", "linear-gradient(135deg,#c4a6ff,#6a3fd2)", "linear-gradient(135deg,#ff9ad5,#d6337e)", "linear-gradient(135deg,#5eead4,#0d9488)", "linear-gradient(135deg,#a5b4fc,#4f46e5)"];
function avatarBg(name: string | null) { let h = 0; for (const c of name ?? "") h = (h * 31 + c.charCodeAt(0)) | 0; return AV_BG[Math.abs(h) % AV_BG.length]; }

function Avatar({ name, pic, big, small }: { name: string | null; pic: string | null; big?: boolean; small?: boolean }) {
  const [bad, setBad] = useState(false);
  const size = big ? " big" : small ? " small" : "";
  // eslint-disable-next-line @next/next/no-img-element
  if (pic && !bad && /^https:\/\//.test(pic)) return <img className={`ux-pic${size}`} src={pic} alt="" referrerPolicy="no-referrer" onError={() => setBad(true)} />;
  return <span className={`ib-avatar${size}`} aria-hidden={small || undefined} style={{ background: avatarBg(name) }}>{initials(name)}</span>;
}

function Conversation({ id, meName, onClose, onChange }: { id: string; meName: string; onClose: () => void; onChange: () => void }) {
  const native = useNativeApp();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState("");
  const [text, setText] = useState("");
  const origin = useGuestOrigin();
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState(false);
  const [orig, setOrig] = useState<Set<string>>(new Set()); // messages showing the original language
  const [trOff, setTrOff] = useState(false); // send in English instead of the guest's language
  const [drafting, setDrafting] = useState(false);
  const [polishing, setPolishing] = useState(false);
  const [before, setBefore] = useState<string | null>(null); // what the host typed, before "Make it sound better"
  const chat = useRef<HTMLDivElement>(null);
  const seen = useRef(0);
  const draftKey = `th_inbox_draft_${id}`;
  const load = useCallback(async (fresh = false) => {
    try { setD(await api<Detail>(`/api/inbox/${id}${fresh ? "?fresh=1" : ""}`)); setErr(""); } catch (e) { setErr((e as Error).message); }
  }, [id]);
  useEffect(() => { load().then(onChange); try { setText(localStorage.getItem(draftKey) ?? ""); } catch {} }, [load, draftKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => poll(() => load(), 20000), [load]);
  useEffect(() => { api(`/api/inbox/${id}/nearby`, { body: {} }).catch(() => undefined); }, [id]); // look up places near this home for AI replies
  // While the AI is writing a draft, check back every few seconds.
  const writing = d?.draft?.status === "working";
  useEffect(() => { if (!writing) return; const h = setInterval(() => load(), 4000); return () => clearInterval(h); }, [writing, load]);
  useEffect(() => { try { if (text) localStorage.setItem(draftKey, text); else localStorage.removeItem(draftKey); } catch {} }, [text, draftKey]);
  useEffect(() => {
    const n = d?.messages.length ?? 0;
    if (n !== seen.current) { seen.current = n; const go = () => {
        const el = chat.current; if (!el) return;
        if (el.scrollHeight > el.clientHeight + 2) el.scrollTo({ top: el.scrollHeight });
        else (el.parentElement?.querySelector(".ib-compose") ?? el.lastElementChild)?.scrollIntoView({ block: "end" }); // phones: the page scrolls, not the chat
      }; requestAnimationFrame(go); setTimeout(go, 250); }
  }, [d]);

  async function send() {
    const body = text.trim(); if (!body || busy) return;
    setBusy(true); setErr("");
    try {
      const r = await api<{ rewritten?: boolean; delivered?: string; queued?: boolean }>(`/api/inbox/${id}/messages`, { body: { text: body, translateTo: d?.guestLang && !trOff ? d.guestLang : null } }); setText(""); setBefore(null); await load(); onChange();
      if (r.rewritten) setErr(`${cn} doesn't allow links, email addresses or phone numbers in messages, so they were taken out. The guest received: “${r.delivered}”`);
      else if (r.queued) setErr(`${cn} is busy, so your message is queued and will be delivered in the next few minutes.`);
    }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  /** The full AI reply (checks the listing's details, Airbnb's rules and past replies), only when the host asks for it. */
  async function aiReply() {
    if (drafting) return;
    setDrafting(true); setErr("");
    try { await api(`/api/inbox/${id}/draft`, { body: { action: "write" } }); await load(); onChange(); }
    catch (e) { setErr((e as Error).message); } finally { setDrafting(false); }
  }
  async function suggest() {
    if (drafting) return;
    setDrafting(true); setErr("");
    try {
      const r = await api<{ text: string }>(`/api/inbox/${id}/suggest`, { body: {} });
      setText((cur) => (cur.trim() ? `${cur.trimEnd()}\n\n${r.text}` : r.text));
      requestAnimationFrame(() => { const el = document.querySelector<HTMLTextAreaElement>(".ib-input textarea"); if (el) { el.style.height = "38px"; el.style.height = Math.min(220, el.scrollHeight) + "px"; el.focus(); } });
    } catch (e) { setErr((e as Error).message); } finally { setDrafting(false); }
  }
  async function improve() {
    const cur = text.trim(); if (!cur || polishing) return;
    setPolishing(true); setErr("");
    try {
      const r = await api<{ text: string }>(`/api/inbox/${id}/polish`, { body: { text: cur } });
      setBefore(text); setText(r.text);
      requestAnimationFrame(() => { const el = document.querySelector<HTMLTextAreaElement>(".ib-input textarea"); if (el) { el.style.height = "38px"; el.style.height = Math.min(220, el.scrollHeight) + "px"; el.focus(); } });
    } catch (e) { setErr((e as Error).message); } finally { setPolishing(false); }
  }
  const flip = (mid: string) => setOrig((cur) => { const n = new Set(cur); if (n.has(mid)) n.delete(mid); else n.add(mid); return n; });
  async function patch(body: Record<string, unknown>) { try { await api(`/api/inbox/${id}`, { method: "PATCH", body }); onChange(); if (body.unread) onClose(); else load(); } catch (e) { setErr((e as Error).message); } }

  if (!d) return <div className="ib-none">{err ? <p className="callout">{err}</p> : <span className="spin" />}</div>;
  const t = d.thread; const [cn, cc] = chan(t.channel); const st = stay(t);
  // The guest is waiting for a reply when their message is the latest one, ignoring TrustiHost's automatic replies.
  const lastIn = !![...d.messages].reverse().find((m) => !m.auto)?.incoming;
  let lastDay = "";
  return (
    <div className="ib-job">
      <header className="ib-bar">
        <button className="ib-back" onClick={onClose} aria-label="Back to inbox">‹ Inbox</button>
        <Avatar name={t.guest_name} pic={t.guest_picture} />
        <div className="grow" style={{ minWidth: 0 }}>
          <h2>{t.guest_name}</h2>
          <span className="muted small">{d.property?.name ?? "Listing not matched"} · <span style={{ color: cc, fontWeight: 600 }}>{cn}</span>{t.reservation_status && t.reservation_status !== "confirmed" ? <> · <b style={{ color: status(t.reservation_status)![1] }}>{status(t.reservation_status)![0]}</b></> : st ? ` · ${st.label}` : ""}</span>
        </div>
        <button className="ib-info-btn" aria-pressed={info} onClick={() => setInfo(!info)}>Details</button>
      </header>
      <div className={`ib-body${info ? " show-info" : ""}`}>
        <div className="ib-convo">
          {(t.channel === "airbnb" || t.channel === "vrbo") && ["request", "inquiry", "preapproved", "offered"].includes(t.reservation_status ?? "") &&
            <Answer id={id} t={t} currency={d.currency} site={cn} done={async (msg) => { await load(); onChange(); setErr(msg); }} />}
          <div className="ib-chat" ref={chat} aria-live="polite">
            {d.messages.length === 0 && <div className="ib-day">No messages in this conversation yet.</div>}
            {d.messages.map((m, i) => {
              const dl = new Date(m.sent_at).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
              const head = dl !== lastDay ? (lastDay = dl) : null;
              const time = new Date(m.sent_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
              return (
                <div key={m.id} className="ux-msg">
                  {head && <div className="ib-day">{head}</div>}
                  {/* The guest's picture sits beside their messages, once per run of messages (on the last one). */}
                  {m.incoming ? <div className="ib-row">
                    <span className="ib-row-av">{!d.messages[i + 1]?.incoming || new Date(d.messages[i + 1].sent_at).toDateString() !== new Date(m.sent_at).toDateString() ? <Avatar name={t.guest_name} pic={t.guest_picture} small /> : null}</span>
                  <div className="bub them">
                    {m.body_en && !orig.has(m.id) ? m.body_en : m.body}
                    {m.body_en && <button type="button" className="ib-tr" onClick={() => flip(m.id)}>{orig.has(m.id) ? "Show English" : `Translated from ${langEn(m.lang)} · Show original`}</button>}
                    {m.attachments?.length > 0 && <div className="ib-photos in">{m.attachments.map((a, i) => isImage(a)
                      ? <a key={i} href={a.url} target="_blank" rel="noreferrer"><img src={a.url} alt={`Attachment ${i + 1}`} referrerPolicy="no-referrer" /></a>
                      : <a key={i} href={a.url} target="_blank" rel="noreferrer" className="ux-file">📎 {a.name || "Attachment"}</a>)}</div>}
                    <time>{time}{m.comm_type && m.comm_type !== "channel" ? ` · ${m.comm_type}` : ""}</time>
                  </div>
                  </div> : <div className="bub me">
                    {m.sender && <div className="who" style={{ color: "rgb(255 255 255 / .75)" }}>{m.sender === meName ? "You" : m.sender}</div>}
                    {m.body_en && !orig.has(m.id) ? m.body_en : m.body}
                    {m.body_en && <button type="button" className="ib-tr me" onClick={() => flip(m.id)}>{orig.has(m.id) ? "Show English" : `Sent in ${langEn(m.lang)} · Show what they got`}</button>}
                    {m.attachments?.length > 0 && <div className="ib-photos in">{m.attachments.map((a, k) => isImage(a)
                      ? <a key={k} href={a.url} target="_blank" rel="noreferrer"><img src={a.url} alt={`Attachment ${k + 1}`} referrerPolicy="no-referrer" /></a>
                      : <a key={k} href={a.url} target="_blank" rel="noreferrer" className="ux-file">📎 {a.name || "Attachment"}</a>)}</div>}
                    <time>{time}{m.comm_type && m.comm_type !== "channel" ? ` · ${m.comm_type}` : ""}</time>
                  </div>}
                </div>
              );
            })}
          </div>
          <div className="ib-compose">
            {err && <p className="callout small">{err}</p>}
            {d.draft && <DraftCard key={d.draft.id || "new"} id={id} draft={d.draft} lang={d.guestLang && !trOff ? d.guestLang : null} first={t.guest_name.split(" ")[0]}
              onDone={async (msg) => { await load(); onChange(); if (msg) setErr(msg); }} onError={setErr} />}
            {native && !text.trim() && <div className="ib-canned" role="group" aria-label="Quick replies">
              {[`Thanks, ${t.guest_name.split(" ")[0]}! 😊`, "I'll check and get back to you shortly.", "Sorry about that, we're sorting it now.", "You're welcome, enjoy your stay!"].map((x) =>
                <button key={x} type="button" onClick={() => { setText(x); requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(".ib-input textarea")?.focus()); }}>{x}</button>)}
            </div>}
            <div className="ib-quick" role="group" aria-label="Reply tools">
              {text.trim()
                ? <button type="button" className="ib-ai" disabled={polishing} onClick={improve} title="Rewrites what you've typed so it reads well and fits the conversation. You check it before sending.">{polishing ? "Improving…" : "✨ Make it sound better"}</button>
                : d.aiDrafts && !d.draft && lastIn
                  ? <button type="button" className="ib-ai" disabled={drafting} onClick={aiReply} title="TrustiHost AI writes a reply for you to check. It only runs when you tap this, so no AI credit is spent otherwise.">{drafting ? "Writing a reply…" : "✨ AI reply"}</button>
                  : <button type="button" className="ib-ai" disabled={drafting} onClick={suggest}>{drafting ? "Writing…" : "✨ Suggest a reply"}</button>}
              {before !== null && <button type="button" onClick={() => { setText(before); setBefore(null); }}>↩ Undo</button>}
              {d.guestLang && <button type="button" className={`ib-trtoggle${trOff ? "" : " on"}`} aria-pressed={!trOff} onClick={() => setTrOff(!trOff)}
                title={trOff ? "Your reply goes in English" : `You write in English; ${t.guest_name.split(" ")[0]} gets it in ${langEn(d.guestLang)}`}>
                🌐 {trOff ? "Send in English" : `Send in ${langEn(d.guestLang)}`}</button>}
            {d.property && origin && (() => {
              const link = reportLink(origin, d.property.slug);
              return <>
                <button type="button" disabled={text.includes(link)} title={link} onClick={() => {
                  const first = (t.guest_name ?? "").split(" ")[0];
                  const line = `If anything isn't working during your stay${first ? `, ${first}` : ""}, you can report it here and we'll get it sorted quickly: ${link}`;
                  setText((cur) => cur.trim() ? `${cur.trimEnd()}\n\n${line}` : line);
                  requestAnimationFrame(() => { const el = document.querySelector<HTMLTextAreaElement>(".ib-input textarea"); if (el) { el.style.height = "38px"; el.style.height = Math.min(160, el.scrollHeight) + "px"; el.focus(); } });
                }}>🔧 Add report-a-problem link</button>
              </>;
            })()}
            </div>
            <div className="ib-input">
              <textarea aria-label={`Reply to ${t.guest_name}`} placeholder={d.guestLang && !trOff ? `Reply in English, sent in ${langEn(d.guestLang)}…` : `Reply on ${cn}…`} value={text} rows={1}
                onChange={(e) => { setText(e.target.value); if (!e.target.value.trim()) setBefore(null); e.target.style.height = "38px"; e.target.style.height = Math.min(220, e.target.scrollHeight) + "px"; }}
                onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); } }} />
              <button className="ib-send" aria-label="Send" disabled={busy || !text.trim()} onClick={send}>
                {busy ? <span className="spin" /> : <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>}
              </button>
            </div>
            <span className="muted small ux-hint">{d.guestLang && !trOff ? `Write in English: it's translated to ${langEn(d.guestLang)} and sent on ${cn}.` : `Goes to the guest on ${cn}.`} Ctrl/⌘ + Enter to send.</span>
          </div>
        </div>
        <aside className="ib-info">
          <div className="ios-group"><div className="ios-cell guest"><Avatar name={t.guest_name} pic={t.guest_picture} big /><span className="grow"><b>{t.guest_name}</b><span className="muted small">{cn} guest</span></span></div></div>
          <div className="ios-group">
            {d.property && <div className="ios-cell"><span className="k">Listing</span><span className="v">{d.property.name}{d.property.city ? `, ${d.property.city}` : ""}</span></div>}
            {st && <div className="ios-cell"><span className="k">Stay</span><span className="v">{st.dates} <span className="muted small">({st.label.toLowerCase()})</span></span></div>}
            {t.guests ? <div className="ios-cell"><span className="k">Guests</span><span className="v">{t.guests}</span></div> : null}
            {t.reservation_status && <div className="ios-cell"><span className="k">Type</span><span className="v" style={{ color: status(t.reservation_status)![1], fontWeight: 700 }}>{status(t.reservation_status)![0]}</span></div>}
            {t.reservation_ref && <div className="ios-cell"><span className="k">Booking ref</span><span className="v mono">#{t.reservation_ref}</span></div>}
            {t.guest_phone && <div className="ios-cell"><span className="k">Phone</span><a className="v" href={`tel:${t.guest_phone}`}>{t.guest_phone}</a></div>}
            {t.guest_email && <div className="ios-cell"><span className="k">Email</span><span className="v small">{t.guest_email}</span></div>}
            {d.property?.code && <div className="ios-cell"><span className="k">Stay code</span><span className="v mono">{d.property.code}</span></div>}
            {d.property && origin && <div className="ios-cell"><span className="k">Report link</span><span className="v"><CopyLink url={reportLink(origin, d.property.slug)} className="btn small" /></span></div>}
          </div>
          {d.issues.length > 0 && <div className="ios-group">
            <div className="ios-cell"><b>Open maintenance at this listing</b></div>
            {d.issues.map((i) => <Link key={i.id} className="ios-cell link" href={`/staff?issue=${i.id}`}>MX-{String(i.ref).padStart(4, "0")} · {i.title}</Link>)}
          </div>}
          <div className="ios-group">
            <button className="ios-cell link" onClick={() => load(true)}>Check for new messages</button>
            <button className="ios-cell link" onClick={() => patch({ unread: true })}>Mark as unread</button>
            {d.autoArchive && t.archived && ["declined", "cancelled", "expired"].includes(t.reservation_status ?? "")
              ? <div className="ios-cell muted small">Archived automatically because this booking was {t.reservation_status}.</div>
              : <button className="ios-cell link" onClick={() => patch({ archived: !t.archived })}>{t.archived ? "Move back to inbox" : "Archive"}</button>}
            {!t.reservation_ref && <button className="ios-cell link" onClick={() => patch({ support: !t.support })}>
              {t.support ? "This is a guest: move to the inbox" : "This is Airbnb support, not a guest"}</button>}
          </div>
          {t.support && <p className="muted small">This looks like a conversation with {cn}&apos;s own team, so it&apos;s kept under Airbnb support: no alerts, no instant reply, and it isn&apos;t counted as a guest enquiry.</p>}
          <p className="muted small">Archiving only hides it in TrustiHost. Nothing changes on {cn}.</p>
        </aside>
      </div>
    </div>
  );
}

const REASONS: [string, string][] = [
  ["dates_not_available", "The dates aren't available"], ["not_comfortable", "I'm not comfortable with this booking"],
  ["listing_not_ready", "The listing isn't ready for guests"], ["different_dates_needed", "I need the guest to pick different dates"],
  ["spam", "This request is spam"], ["other", "Another reason (explain in the message)"],
];

/** Accept / decline a booking request, or pre-approve an enquiry, without leaving the inbox. */
function Answer({ id, t, site, currency, done }: { id: string; t: Detail["thread"]; site: string; currency: string | null; done: (msg: string) => Promise<void> }) {
  const [step, setStep] = useState<"" | "accept" | "decline" | "preapprove" | "offer" | "withdraw">("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const vrbo = t.channel === "vrbo";
  const max = vrbo ? 250 : 500;
  const first = t.guest_name.split(/\s+/)[0] || "The guest";
  const dates = t.check_in && t.check_out ? `${day(t.check_in)} – ${day(t.check_out)}` : null;
  const request = t.reservation_status === "request";
  const reasons = vrbo ? REASONS.slice(0, 1) : REASONS;

  const o = t.reservation_status === "offered" ? t.offer : null;
  const oExpired = !!o?.expiresAt && Date.parse(o.expiresAt) < Date.now();
  async function withdraw() {
    setBusy(true);
    try { await api(`/api/inbox/${id}/offer`, { method: "DELETE" }); setStep(""); await done(`Offer withdrawn. ${first} can no longer book it.`); }
    catch (e) { await done((e as Error).message); } finally { setBusy(false); }
  }

  async function go(action: string) {
    setBusy(true);
    try {
      await api(`/api/inbox/${id}/answer`, { body: { action, reason, message } });
      setStep("");
      await done(action === "accept" ? `Accepted. ${site} is confirming the booking; it will appear in your calendar in a moment.`
        : action === "decline" ? `Declined. ${site} has sent your message to ${first}.`
        : `Pre-approved. ${first} can now book those dates on ${site} without waiting for you.`);
    } catch (e) {
      // Shown by the conversation too, because the request may have changed (answered on the site, expired) and this panel then goes.
      await done((e as Error).message);
    } finally { setBusy(false); }
  }

  return (
    <div className="ib-answer" role="region" aria-label={request ? "Booking request" : "Enquiry"}>
      {step === "offer" && <OfferForm id={id} t={t} site={site} currency={currency} first={first} cancel={() => setStep("")} done={done} />}
      {step === "withdraw" && o && <>
        <p>Withdraw the offer to {first}? They won&apos;t be able to book it any more. You can send a new one afterwards.</p>
        <div className="row">
          <button className="ios-btn danger" disabled={busy} onClick={withdraw}>{busy ? <span className="spin" /> : "Yes, withdraw"}</button>
          <button className="ios-btn ghost" disabled={busy} onClick={() => setStep("")}>Not now</button>
        </div>
      </>}
      {step === "" && o && <>
        <p><b>{oExpired ? "Your offer has expired" : `Offer sent to ${first}`}</b>: {o.checkIn && o.checkOut ? `${day(o.checkIn)} – ${day(o.checkOut)}` : ""}
          {o.nights ? ` · ${o.nights} night${o.nights === 1 ? "" : "s"}` : ""}{o.guests ? ` · ${o.guests} guest${o.guests === 1 ? "" : "s"}` : ""}
          {o.totalPrice != null ? ` · ${price(o.totalPrice, o.currency)} total` : ""}.{" "}
          {oExpired ? `${first} can no longer book it.` : o.expiresAt ? `${first} can book it until ${new Date(o.expiresAt).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.` : `${first} can book it now on ${site}.`}
          <span className="muted small"> Sent by {o.sentBy}.</span></p>
        <div className="row">
          {oExpired ? <button className="ios-btn" onClick={() => setStep("offer")}>Send a new offer</button>
            : <button className="ios-btn ghost" onClick={() => setStep("withdraw")}>Withdraw offer</button>}
        </div>
      </>}
      {step === "" && !o && <>
        <p>{request
          ? <><b>{first} wants to book</b>{dates ? ` ${dates}` : ""}{t.guests ? ` · ${t.guests} guest${t.guests === 1 ? "" : "s"}` : ""}. {site} cancels requests that aren't answered within 24 hours.</>
          : t.reservation_status === "preapproved" ? <><b>You pre-approved {first}.</b> They can book at your listed price. To offer different dates or a different price, send a special offer.</>
          : <><b>{first} is asking</b>{dates ? ` about ${dates}` : ""}. Pre-approve to let them book at your listed price, or send a special offer with your own dates and price.</>}</p>
        <div className="row">
          {request ? <>
            <button className="ios-btn" onClick={() => setStep("accept")}>Accept</button>
            <button className="ios-btn ghost" onClick={() => { setStep("decline"); setReason(vrbo ? "dates_not_available" : ""); }}>Decline</button>
          </> : <>
            {t.reservation_status === "inquiry" && <button className="ios-btn" onClick={() => setStep("preapprove")}>Pre-approve</button>}
            <button className={`ios-btn${t.reservation_status === "inquiry" ? " ghost" : ""}`} onClick={() => setStep("offer")}>Send special offer</button>
          </>}
        </div>
      </>}
      {(step === "accept" || step === "preapprove") && <>
        <p>{step === "accept" ? <>Accept {first}&apos;s booking{dates ? ` for ${dates}` : ""}? It becomes a confirmed {site} booking.</>
          : <>Pre-approve {first}{dates ? ` for ${dates}` : ""}? They can then book straight away at your listed price.</>}</p>
        <div className="row">
          <button className="ios-btn" disabled={busy} onClick={() => go(step)}>{busy ? <span className="spin" /> : step === "accept" ? "Yes, accept" : "Yes, pre-approve"}</button>
          <button className="ios-btn ghost" disabled={busy} onClick={() => setStep("")}>Not now</button>
        </div>
      </>}
      {step === "decline" && <>
        <label className="small"><b>Why are you declining?</b> {site} asks for a reason.
          <select value={reason} onChange={(e) => setReason(e.target.value)} disabled={vrbo}>
            {!vrbo && <option value="">Choose a reason…</option>}
            {reasons.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        {vrbo && <span className="muted small">Vrbo only allows this reason here. For any other reason, decline in the Vrbo app.</span>}
        <label className="small"><b>Message to {first}</b> ({site} sends it with the decline)
          <textarea rows={3} maxLength={max} value={message} placeholder="Sorry, those dates are no longer available." onChange={(e) => setMessage(e.target.value)} />
        </label>
        <span className="muted small">{message.length}/{max}</span>
        <div className="row">
          <button className="ios-btn danger" disabled={busy || !reason || !message.trim()} onClick={() => go("decline")}>{busy ? <span className="spin" /> : "Decline request"}</button>
          <button className="ios-btn ghost" disabled={busy} onClick={() => setStep("")}>Back</button>
        </div>
      </>}
    </div>
  );
}

const price = (n: number, cur: string | null) => {
  try { return cur ? n.toLocaleString("en-GB", { style: "currency", currency: cur }) : n.toLocaleString("en-GB", { maximumFractionDigits: 2 }); } catch { return `${n} ${cur ?? ""}`.trim(); }
};
const plusDays = (iso: string, n: number) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Your own dates, party and price for an enquiry. Airbnb: one total. Vrbo: rent + cleaning + deposit, with Vrbo's guest total on request. */
function OfferForm({ id, t, site, currency, first, cancel, done }: { id: string; t: Detail["thread"]; site: string; currency: string | null; first: string; cancel: () => void; done: (msg: string) => Promise<void> }) {
  const vrbo = t.channel === "vrbo";
  const future = t.check_in && t.check_in >= today();
  const [f, setF] = useState({ checkIn: future ? t.check_in! : "", checkOut: future && t.check_out ? t.check_out : "", adults: String(Math.max(1, t.guests ?? 1)), children: "0",
    totalPrice: "", rentalAmount: "", cleaning: "", deposit: "", message: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [quote, setQuote] = useState<{ totalPrice: number | null; currency: string | null; lines: { label: string; value: string }[] } | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setF({ ...f, [k]: e.target.value }); setQuote(null); setErr(""); };
  const nights = f.checkIn && f.checkOut && f.checkOut > f.checkIn ? Math.round((Date.parse(f.checkOut) - Date.parse(f.checkIn)) / 86400000) : 0;
  const ready = nights > 0 && Number(f.adults) >= 1 && (vrbo ? Number(f.rentalAmount) > 0 : Number(f.totalPrice) > 0);
  const cur = currency ? ` (${currency})` : "";

  async function submit(preview: boolean) {
    setBusy(true); setErr("");
    try {
      if (preview) { setQuote(await api(`/api/inbox/${id}/offer`, { body: { ...f, preview: true } })); return; }
      await api(`/api/inbox/${id}/offer`, { body: f });
      cancel();
      await done(`Special offer sent. ${first} has been told on ${site} and can book it straight away.`);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  return <>
    <p><b>Special offer for {first}</b></p>
    <div className="ib-offer-grid">
      <label className="small">Check-in<input type="date" min={today()} value={f.checkIn} onChange={(e) => { const v = e.target.value; setF({ ...f, checkIn: v, checkOut: f.checkOut && f.checkOut > v ? f.checkOut : v ? plusDays(v, 1) : "" }); setQuote(null); }} /></label>
      <label className="small">Check-out<input type="date" min={f.checkIn ? plusDays(f.checkIn, 1) : today()} value={f.checkOut} onChange={set("checkOut")} /></label>
      <label className="small">Adults<input type="number" inputMode="numeric" min={1} max={50} value={f.adults} onChange={set("adults")} /></label>
      <label className="small">Children<input type="number" inputMode="numeric" min={0} max={50} value={f.children} onChange={set("children")} /></label>
    </div>
    {vrbo ? <div className="ib-offer-grid">
      <label className="small">Rent for the stay{cur}<input type="number" inputMode="decimal" min={0} step="0.01" value={f.rentalAmount} onChange={set("rentalAmount")} /></label>
      <label className="small">Cleaning fee{cur}<input type="number" inputMode="decimal" min={0} step="0.01" value={f.cleaning} onChange={set("cleaning")} placeholder="Optional" /></label>
      <label className="small">Damage deposit{cur}<input type="number" inputMode="decimal" min={0} step="0.01" value={f.deposit} onChange={set("deposit")} placeholder="Optional" /></label>
    </div> : <label className="small">Total price for the whole stay{cur}
      <input type="number" inputMode="decimal" min={0} step="0.01" value={f.totalPrice} onChange={set("totalPrice")} />
      <span className="muted small">Airbnb charges {first} exactly this, in your Airbnb listing&apos;s currency{currency ? "" : " (the one your Airbnb prices are in)"}.</span></label>}
    {vrbo && <label className="small">Message to {first} (optional)<textarea rows={2} maxLength={2000} value={f.message} onChange={set("message")} placeholder="Here's a custom quote for your stay." /></label>}
    {nights > 0 && <span className="small"><b>{nights} night{nights === 1 ? "" : "s"}</b>, {day(f.checkIn)} – {day(f.checkOut)}{!vrbo && Number(f.totalPrice) > 0 ? ` · ${first} pays ${price(Number(f.totalPrice), currency)}` : ""}</span>}
    {quote && <div className="ib-quote small">
      {quote.lines.map((l, i) => <div key={i}><span>{l.label}</span><span>{l.value}</span></div>)}
      {quote.totalPrice != null && <div><b>{first} pays</b><b>{price(quote.totalPrice, quote.currency ?? currency)}</b></div>}
    </div>}
    {err && <p className="callout small">{err}</p>}
    <div className="row">
      {vrbo && !quote && <button className="ios-btn ghost" disabled={busy || !ready} onClick={() => submit(true)}>{busy ? <span className="spin" /> : "See guest total"}</button>}
      <button className="ios-btn" disabled={busy || !ready} onClick={() => submit(false)}>{busy ? <span className="spin" /> : "Send offer"}</button>
      <button className="ios-btn ghost" disabled={busy} onClick={cancel}>Back</button>
    </div>
  </>;
}

/** The AI's reply, waiting for the host to approve, edit or discard it. Nothing goes to the guest until "Approve & send". */
function DraftCard({ id, draft, lang, first, onDone, onError }: { id: string; draft: Draft; lang: string | null; first: string; onDone: (msg?: string) => void; onError: (m: string) => void }) {
  const [text, setText] = useState(draft.body);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false); // compact by default, so the conversation stays readable
  const [busy, setBusy] = useState<"" | "send" | "discard" | "again" | "polish">("");
  const [before, setBefore] = useState<string | null>(null);
  async function improve() {
    if (busy || !text.trim()) return;
    setBusy("polish"); onError("");
    try { const r = await api<{ text: string }>(`/api/inbox/${id}/polish`, { body: { text } }); setBefore(text); setText(r.text); }
    catch (e) { onError((e as Error).message); } finally { setBusy(""); }
  }
  useEffect(() => { if (!editing) setText(draft.body); }, [draft.body, editing]);
  const gaps = /\[[^\]]{2,60}\]/.test(text);
  async function act(action: "send" | "discard" | "again") {
    if (busy) return;
    setBusy(action); onError("");
    try {
      const r = await api<{ sent?: { rewritten?: boolean; delivered?: string; queued?: boolean } | null }>(`/api/inbox/${id}/draft`, { body: { action, draftId: draft.id, text: editing ? text : undefined, translateTo: lang } });
      if (action === "again") { await onDone(); return; }
      onDone(r.sent?.rewritten ? `Links, emails and phone numbers aren't allowed, so they were taken out. ${first} received: “${r.sent.delivered}”` : r.sent?.queued ? "The site is busy, so the reply is queued and will be delivered in the next few minutes." : undefined);
    } catch (e) { onError((e as Error).message); } finally { setBusy(""); }
  }
  if (draft.status === "working") return (
    <div className="ib-draft working" role="status"><span className="spin" /> <b>TrustiHost AI is writing a reply to {first}…</b> <span className="muted small">You'll approve it before anything is sent.</span></div>
  );
  if (draft.status === "failed") return (
    <div className="ib-draft failed"><b>The AI couldn't write a draft this time.</b>
      <div className="ib-draft-acts"><button type="button" className="btn small" disabled={!!busy} onClick={() => act("again")}>{busy === "again" ? "Writing…" : "Try again"}</button></div></div>
  );
  const checks = draft.warnings.length + draft.missing.length;
  const full = open || editing;
  return (
    <div className={`ib-draft${draft.needs_host ? " check" : ""}${full ? " open" : " compact"}`} aria-label="AI reply draft">
      <button type="button" className="ib-draft-h" aria-expanded={full} onClick={() => !editing && setOpen(!open)}>
        <b>✨ AI draft</b><span>Waiting for your approval{lang ? ` · sent in ${langEn(lang)}` : ""}</span>
        {checks > 0 && <span className="ib-draft-n">{checks} to check</span>}
        {!!draft.learned && full && <span className="ib-draft-learn">Based on {draft.learned} past {draft.learned === 1 ? "reply" : "replies"} for this home</span>}
        {!editing && <span className="ib-draft-more">{open ? "Show less ▴" : "Read it ▾"}</span>}
      </button>
      {full && checks > 0 && (
        <div className="ib-draft-check"><b>Check before sending</b>
          <ul>{[...draft.warnings, ...draft.missing].map((m, i) => <li key={i}>{m}</li>)}</ul></div>
      )}
      {editing
        ? <textarea aria-label="Edit the AI draft" value={text} rows={5} onChange={(e) => setText(e.target.value)} />
        : <p className="ib-draft-body" onClick={() => !open && setOpen(true)}>{text}</p>}
      {gaps && <p className="ib-draft-gap small">Fill in the [gaps] before sending.</p>}
      <div className="ib-draft-acts">
        <button type="button" className="btn primary small" disabled={!!busy || gaps || !text.trim()} onClick={() => act("send")}>{busy === "send" ? "Sending…" : editing ? "Send edited reply" : "Approve & send"}</button>
        {!editing && <button type="button" className="btn small" disabled={!!busy} onClick={() => setEditing(true)}>Edit</button>}
        {editing && <button type="button" className="btn small" disabled={!!busy || !text.trim()} onClick={improve}>{busy === "polish" ? "Improving…" : "✨ Make it sound better"}</button>}
        {editing && before !== null && <button type="button" className="btn small" disabled={!!busy} onClick={() => { setText(before); setBefore(null); }}>↩ Undo</button>}
        <button type="button" className="btn small" disabled={!!busy} onClick={() => act("again")}>{busy === "again" ? "Writing…" : "Write again"}</button>
        <button type="button" className="btn small ghost" disabled={!!busy} onClick={() => act("discard")}>{busy === "discard" ? "…" : "Discard"}</button>
      </div>
    </div>
  );
}

/** iPhone app: swipe a conversation left to archive it (or move it back). */
function Swipe({ on, label, onSwipe, children }: { on: boolean; label: string; onSwipe: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const st = useRef<{ x: number; y: number; dx: number; lock: boolean } | null>(null);
  const swallow = useRef(false);
  if (!on) return <>{children}</>;
  const row = () => box.current?.firstElementChild as HTMLElement | null;
  const reset = () => { const r = row(); if (r) { r.style.transition = "transform .2s"; r.style.transform = ""; } box.current?.classList.remove("go"); };
  return (
    <div ref={box} className="ib-swipe" data-label={label}
      onClickCapture={(e) => { if (swallow.current) { e.stopPropagation(); e.preventDefault(); swallow.current = false; } }}
      onTouchStart={(e) => { const t = e.touches[0]; st.current = { x: t.clientX, y: t.clientY, dx: 0, lock: false }; const r = row(); if (r) r.style.transition = ""; }}
      onTouchMove={(e) => {
        const s = st.current; if (!s) return; const t = e.touches[0]; const dx = t.clientX - s.x, dy = t.clientY - s.y;
        if (!s.lock) { if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) s.lock = true; else if (Math.abs(dy) > 10) { st.current = null; return; } else return; }
        s.dx = Math.min(0, dx); const r = row(); if (r) r.style.transform = `translateX(${s.dx}px)`;
        box.current?.classList.toggle("go", s.dx < -90);
      }}
      onTouchEnd={() => {
        const s = st.current; st.current = null; if (!s?.lock) return; swallow.current = true; setTimeout(() => { swallow.current = false; }, 400);
        if (s.dx < -90) { const r = row(); if (r) { r.style.transition = "transform .18s"; r.style.transform = "translateX(-100%)"; } setTimeout(() => { onSwipe(); reset(); }, 180); }
        else reset();
      }}>
      {children}
    </div>
  );
}
