"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import StaffGate from "@/components/StaffGate";
import ComingSoon from "@/components/ComingSoon";
import { api, ago, poll } from "@/components/client";

type Cat = { category: string; rating: number | null; comment: string | null };
type Review = {
  id: string; platform: string | null; property: string | null; confirmation_code: string | null; guest_name: string | null; guest_avatar: string | null;
  rating: number | null; categories: Cat[]; public_review: string | null; private_feedback: string | null; recommended: boolean | null;
  lang?: string | null; public_en?: string | null; private_en?: string | null;
  response: string | null; response_at: string | null; replied_by: string | null; submitted_at: string | null; expires_at: string | null;
  auto_status: string | null; auto_error: string | null; auto_due?: string;
};
type Tpl = { id: string; name: string; body: string };
type Data = { reviews: Review[]; stats: { avg: number | null; total: number; reply: number; low: number; to_review: number }; sync: { synced_at: string | null; error: string | null } | null;
  auto: { on: boolean }; templates: Tpl[] };
type Tab = "from" | "yours" | "auto";
type Filter = "all" | "reply" | "low";

const SITE: Record<string, [string, string]> = { airbnb: ["Airbnb", "#ff385c"], booking: ["Booking.com", "#1a5fd6"], vrbo: ["Vrbo", "#1c2f6b"], expedia: ["Expedia", "#b8860b"] };
const site = (p: string | null) => SITE[p ?? ""] ?? ["Booking site", "#7a6a9b"];
const CAT: Record<string, string> = {
  cleanliness: "Cleanliness", communication: "Communication", respect_house_rules: "House rules", accuracy: "Accuracy", checkin: "Check-in", check_in: "Check-in",
  location: "Location", value: "Value", comfort: "Comfort", facilities: "Facilities", staff: "Staff",
};
const catName = (c: string) => CAT[c] ?? c.replace(/_/g, " ").replace(/^\w/, (x) => x.toUpperCase());
const date = (s: string) => new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const initials = (n: string | null) => (n ?? "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "G";

function Stars({ n, size = 16 }: { n: number | null; size?: number }) {
  if (n == null) return null;
  const v = Math.max(0, Math.min(5, n));
  return <span className="rv-stars" style={{ fontSize: size }} aria-label={`${Math.round(v * 10) / 10} out of 5 stars`}>
    <span className="rv-stars-on" style={{ width: `${(v / 5) * 100}%` }}>★★★★★</span>★★★★★</span>;
}

function Avatar({ name, pic }: { name: string | null; pic: string | null }) {
  const [bad, setBad] = useState(false);
  // eslint-disable-next-line @next/next/no-img-element
  if (pic && !bad) return <img className="ux-pic" src={pic} alt="" referrerPolicy="no-referrer" onError={() => setBad(true)} />;
  return <span className="ib-avatar">{initials(name)}</span>;
}

export default function ReviewsPage() {
  const [mode, setMode] = useState<"loading" | "on" | "soon">("loading");
  useEffect(() => { api<{ services?: { inbox?: boolean } }>("/api/staff/me").then((d) => setMode(d.services?.inbox ? "on" : "soon")).catch(() => setMode("soon")); }, []);
  if (mode === "soon") return <ComingSoon portal="inbox" />;
  if (mode === "loading") return <main className="wrap"><div className="col"><p className="muted">Loading…</p></div></main>;
  return <StaffGate>{(me) => <main className="wrap"><div className="col ios rv-page"><Reviews meName={me.name} admin={me.is_admin} /></div></main>}</StaffGate>;
}

function Reviews({ meName, admin }: { meName: string; admin: boolean }) {
  const [tab, setTab] = useState<Tab>("from");
  const [filter, setFilter] = useState<Filter>("all");
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const load = useCallback(() => api<Data>(`/api/reviews?tab=${tab === "auto" ? "from" : tab}&filter=${filter}`).then((d) => { setData(d); setErr(""); }).catch((e) => setErr(e.message)), [tab, filter]);
  useEffect(() => { setData(null); load(); }, [load]);
  useEffect(() => poll(load, 60000), [load]);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("tab") === "yours") setTab("yours");
    if (q.get("tab") === "auto") setTab("auto");
    setFocus(q.get("r"));
  }, []);
  useEffect(() => { if (focus && data) document.getElementById(`rv-${focus}`)?.scrollIntoView({ block: "center" }); }, [focus, data]);
  async function refresh() {
    setSyncing(true); setErr("");
    try { await api("/api/reviews/sync", { body: {} }); await load(); } catch (e) { setErr((e as Error).message); } finally { setSyncing(false); }
  }
  const done = async (msg: string) => { setNote(msg); await load(); };
  const s = data?.stats;
  const rows = data?.reviews ?? null;

  return (
    <>
      <div className="rv-head">
        <div className="row" style={{ alignItems: "center" }}>
          <h1 className="grow">Reviews</h1>
          <button className="ux-refresh" onClick={refresh} disabled={syncing} aria-label="Get new reviews" title="Get new reviews">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={syncing ? "spinning" : ""}><path d="M20 11a8 8 0 0 0-14.8-4M4 4v4h4M4 13a8 8 0 0 0 14.8 4M20 20v-4h-4" /></svg>
          </button>
        </div>
        <p className="ux-src"><span className="ux-ha">Airbnb · Booking.com · Vrbo · Expedia</span>{data?.sync?.synced_at ? `Updated ${ago(data.sync.synced_at)}` : "Connecting…"}{data?.sync?.error ? <b> · {data.sync.error}</b> : null}</p>
        {s && s.total > 0 && <div className="rv-summary">
          {s.avg != null && <span><b className="rv-avg">{s.avg.toFixed(2)}</b> <Stars n={s.avg} size={18} /></span>}
          <span className="muted">{s.total} review{s.total === 1 ? "" : "s"} from guests</span>
        </div>}
        <div className="ios-seg" role="group" aria-label="Which reviews">
          <button aria-pressed={tab === "from"} onClick={() => setTab("from")}>From guests</button>
          <button aria-pressed={tab === "yours"} onClick={() => setTab("yours")}>Review your guests{s?.to_review ? ` (${s.to_review})` : ""}</button>
          <button aria-pressed={tab === "auto"} onClick={() => setTab("auto")}>Auto-replies{data?.auto.on ? " · On" : ""}</button>
        </div>
        {tab === "from" && <div className="ib-filters" role="group" aria-label="Filter">
          {([["all", "All"], ["reply", "Needs a reply"], ["low", "1–3 stars"]] as [Filter, string][]).map(([k, l]) => {
            const n = k === "reply" ? s?.reply : k === "low" ? s?.low : 0;
            return <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}{n ? <span className="n">{n}</span> : null}</button>;
          })}
        </div>}
      </div>
      {err && <p className="callout">{err}</p>}
      {note && <p className="callout ok" role="status">{note} <button className="linkish" onClick={() => setNote("")}>OK</button></p>}
      {tab === "auto" ? <AutoReplies admin={admin} changed={load} /> : rows === null ? <p className="muted">Loading…</p> : rows.length === 0 ? (
        <div className="ios-card rv-empty"><b>{tab === "yours" ? "No guests to review right now" : filter === "reply" ? "You've replied to every review" : filter === "low" ? "No low ratings" : "No reviews yet"}</b>
          <span className="muted small">{tab === "yours" ? "After a guest checks out, they appear here while the site still lets you review them (Airbnb: 14 days)." : "Reviews from Airbnb, Booking.com, Vrbo and Expedia appear here."}</span></div>
      ) : (
        <div className="rv-list">
          {rows.map((r) => tab === "from"
            ? <GuestReview key={r.id} r={r} meName={meName} focus={focus === r.id} done={done} templates={data?.templates ?? []} />
            : <YourReview key={r.id} r={r} focus={focus === r.id} done={done} />)}
        </div>
      )}
    </>
  );
}

function Head({ r, children }: { r: Review; children?: React.ReactNode }) {
  const [sn, sc] = site(r.platform);
  return (
    <div className="rv-top">
      <Avatar name={r.guest_name} pic={r.guest_avatar} />
      <div className="grow" style={{ minWidth: 0 }}>
        <b>{r.guest_name || "Guest"}</b>
        <span className="muted small">{r.property ?? "Listing not matched"}{r.confirmation_code ? ` · ${r.confirmation_code}` : ""}</span>
      </div>
      <div className="rv-meta">
        <span className="ios-pill" style={{ background: sc + "1f", color: sc }}>{sn}</span>
        {children}
      </div>
    </div>
  );
}

function Cats({ cats }: { cats: Cat[] }) {
  const c = cats.filter((x) => x.rating != null);
  if (!c.length) return null;
  return <div className="rv-cats">{c.map((x) => <span key={x.category}><span className="muted">{catName(x.category)}</span> <b>{x.rating}</b>★</span>)}</div>;
}

/** A guest's review of the stay, with your public reply (or a box to write one). */
function GuestReview({ r, meName, focus, done, templates }: { r: Review; meName: string; focus: boolean; done: (m: string) => Promise<void>; templates: Tpl[] }) {
  const [sn] = site(r.platform);
  const [text, setText] = useState("");
  const [sign, setSign] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const draftKey = `th_review_draft_${r.id}`;
  useEffect(() => { try { setText(localStorage.getItem(draftKey) ?? ""); } catch {} }, [draftKey]);
  useEffect(() => { try { if (text) localStorage.setItem(draftKey, text); else localStorage.removeItem(draftKey); } catch {} }, [text, draftKey]);
  const first = (r.guest_name ?? "").split(/\s+/)[0] || "the guest";

  async function stopAuto() {
    setBusy(true); setErr("");
    try { await api(`/api/reviews/${r.id}/auto`, { method: "DELETE" }); await done("The automatic reply is cancelled. You can write your own."); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  async function post() {
    setBusy(true); setErr("");
    try {
      const x = await api<{ queued?: boolean }>(`/api/reviews/${r.id}/reply`, { body: { message: text, ...(sign.trim() ? { name: sign.trim() } : {}) } });
      setText(""); setConfirm(false);
      await done(x.queued ? `Reply sent to ${sn}. It can take a little while to appear there.` : `Your reply is now on ${sn}.`);
    } catch (e) { setErr((e as Error).message); setConfirm(false); } finally { setBusy(false); }
  }

  return (
    <article id={`rv-${r.id}`} className={`ios-card rv-card${focus ? " focus" : ""}`}>
      <Head r={r}><Stars n={r.rating} />{r.submitted_at && <span className="muted small">{date(r.submitted_at)}</span>}</Head>
      {r.public_review ? <Said text={r.public_review} en={r.public_en} lang={r.lang} /> : <p className="muted small">No written review, just a rating.</p>}
      <Cats cats={r.categories} />
      {r.private_feedback && <div className="rv-private"><b>Private note to you</b> (only you can see this)<Said text={r.private_feedback} en={r.private_en} lang={r.lang} plain /></div>}
      {r.response ? (
        <div className="rv-reply"><b>Your reply</b>{r.replied_by === "Auto-reply" ? <span className="ios-pill rv-auto">Auto-reply</span> : null}{r.response_at ? <span className="muted small"> · {date(r.response_at)}</span> : null}{r.replied_by && r.replied_by !== "Auto-reply" ? <span className="muted small"> · by {r.replied_by === meName ? "you" : r.replied_by}</span> : null}<p>{r.response}</p></div>
      ) : (
        <div className="rv-write">
          {r.auto_due && <div className="rv-autonote small"><span>⏱ An automatic reply goes out {Date.parse(r.auto_due) <= Date.now() ? "in the next few minutes" : `at ${new Date(r.auto_due).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}`}.</span>
            <button className="linkish" disabled={busy} onClick={stopAuto}>Cancel it and reply myself</button></div>}
          {r.auto_status === "failed" && <p className="callout small">The automatic reply didn&apos;t go through{r.auto_error ? `: ${r.auto_error}` : "."} You can reply yourself below.</p>}
          {templates.length > 0 && <div className="rv-tpls" role="group" aria-label="Use a template"><span className="muted small">Use a template:</span>
            {templates.map((tp) => <button key={tp.id} type="button" onClick={() => { setText(fill(tp.body, r)); setConfirm(false); }}>{tp.name}</button>)}</div>}
          <label className="small"><span><b>Reply publicly</b> (shown under the review on {sn})</span>
            <textarea rows={3} maxLength={5000} value={text} onChange={(e) => { setText(e.target.value); setConfirm(false); }} placeholder={`Thank you, ${first}! We're so glad you enjoyed your stay.`} />
          </label>
          {r.platform === "vrbo" && <label className="small">Sign as (optional, otherwise your Vrbo host name)<input type="text" maxLength={80} value={sign} onChange={(e) => setSign(e.target.value)} /></label>}
          {err && <p className="callout small">{err}</p>}
          {confirm ? <>
            <p className="small"><b>Post this reply on {sn}?</b> Everyone can see it, and it can&apos;t be changed or deleted afterwards.</p>
            <div className="row"><button className="ios-btn" disabled={busy} onClick={post}>{busy ? <span className="spin" /> : "Post reply"}</button><button className="ios-btn ghost" disabled={busy} onClick={() => setConfirm(false)}>Keep editing</button></div>
          </> : <div className="row"><button className="ios-btn" disabled={!text.trim()} onClick={() => setConfirm(true)}>Reply</button></div>}
        </div>
      )}
    </article>
  );
}

function StarPick({ label, value, set }: { label: string; value: number; set: (n: number) => void }) {
  return (
    <div className="rv-pick" role="radiogroup" aria-label={label}>
      <span className="small">{label}</span>
      <span>{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} star${n === 1 ? "" : "s"}`} className={n <= value ? "on" : ""} onClick={() => set(n)}>★</button>)}</span>
    </div>
  );
}

/** A guest you can review (or have reviewed). Airbnb: written review, three category stars, would-host-again. Vrbo / Expedia: stars only. */
function YourReview({ r, focus, done }: { r: Review; focus: boolean; done: (m: string) => Promise<void> }) {
  const [sn] = site(r.platform);
  const airbnb = r.platform === "airbnb";
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [pub, setPub] = useState("");
  const [priv, setPriv] = useState("");
  const [rt, setRt] = useState({ cleanliness: 0, communication: 0, respect_house_rules: 0 });
  const [overall, setOverall] = useState(0);
  const [again, setAgain] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const first = (r.guest_name ?? "").split(/\s+/)[0] || "the guest";
  const left = r.expires_at ? Math.ceil((Date.parse(r.expires_at) - Date.now()) / 86400000) : null;
  const ready = airbnb ? !!pub.trim() && rt.cleanliness > 0 && rt.communication > 0 && rt.respect_house_rules > 0 && again !== null : overall > 0;

  async function submit() {
    setBusy(true); setErr("");
    try {
      const ratings = Object.fromEntries(Object.entries(rt).filter(([, v]) => v > 0));
      await api(`/api/reviews/${r.id}/guest`, { body: { publicReview: pub, privateFeedback: priv, ratings, overall, recommended: again } });
      setOpen(false); setConfirm(false);
      await done(airbnb ? `Your review of ${first} is on Airbnb.` : `Your rating of ${first} is saved on ${sn}.`);
    } catch (e) { setErr((e as Error).message); setConfirm(false); } finally { setBusy(false); }
  }

  if (r.submitted_at) return (
    <article id={`rv-${r.id}`} className={`ios-card rv-card${focus ? " focus" : ""}`}>
      <Head r={r}><Stars n={r.rating} /><span className="ios-pill st-fixed">Reviewed</span></Head>
      {r.public_review && <p className="rv-text">{r.public_review}</p>}
      <Cats cats={r.categories} />
      {r.recommended != null && <span className="small">{r.recommended ? "✓ You'd host them again" : "✗ You wouldn't host them again"}</span>}
      {r.private_feedback && <div className="rv-private"><b>Private note to {first}</b><p>{r.private_feedback}</p></div>}
    </article>
  );

  return (
    <article id={`rv-${r.id}`} className={`ios-card rv-card${focus ? " focus" : ""}`}>
      <Head r={r}>{left != null && <span className={`small ${left <= 3 ? "rv-due" : "muted"}`}>{left <= 0 ? "Last day" : `${left} day${left === 1 ? "" : "s"} left`}</span>}</Head>
      {!open ? <div className="row"><button className="ios-btn" onClick={() => setOpen(true)}>Review {first}</button>
        <span className="muted small" style={{ alignSelf: "center" }}>{airbnb ? "A written review, stars, and whether you'd host them again." : `${sn} asks for stars only. The guest doesn't see them.`}</span></div> : (
        <div className="rv-write">
          {airbnb && <label className="small"><span><b>Your review</b> (shown on {first}&apos;s Airbnb profile)</span>
            <textarea rows={3} maxLength={1000} value={pub} onChange={(e) => { setPub(e.target.value); setConfirm(false); }} placeholder={`${first} was a great guest. The home was left clean and communication was easy.`} />
            <span className="muted small">{pub.length}/1000</span></label>}
          {!airbnb && <StarPick label="Overall" value={overall} set={(n) => { setOverall(n); setConfirm(false); }} />}
          <StarPick label={`Cleanliness${airbnb ? "" : " (optional)"}`} value={rt.cleanliness} set={(n) => { setRt({ ...rt, cleanliness: n }); setConfirm(false); }} />
          <StarPick label={`Communication${airbnb ? "" : " (optional)"}`} value={rt.communication} set={(n) => { setRt({ ...rt, communication: n }); setConfirm(false); }} />
          <StarPick label={`Following house rules${airbnb ? "" : " (optional)"}`} value={rt.respect_house_rules} set={(n) => { setRt({ ...rt, respect_house_rules: n }); setConfirm(false); }} />
          <div className="rv-pick" role="radiogroup" aria-label="Would you host them again?">
            <span className="small">Would you host {first} again?{airbnb ? "" : " (optional)"}</span>
            <span className="ios-seg"><button type="button" aria-pressed={again === true} onClick={() => { setAgain(true); setConfirm(false); }}>Yes</button><button type="button" aria-pressed={again === false} onClick={() => { setAgain(false); setConfirm(false); }}>No</button></span>
          </div>
          {airbnb && <label className="small"><span><b>Private note to {first}</b> (optional, not published)</span>
            <textarea rows={2} maxLength={1000} value={priv} onChange={(e) => setPriv(e.target.value)} placeholder="Thanks for leaving the place so tidy!" /></label>}
          {err && <p className="callout small">{err}</p>}
          {confirm ? <>
            <p className="small"><b>{airbnb ? "Publish this review on Airbnb?" : `Save this rating on ${sn}?`}</b> {airbnb ? "It's published straight away and can't be changed afterwards." : "It can't be changed afterwards."}</p>
            <div className="row"><button className="ios-btn" disabled={busy} onClick={submit}>{busy ? <span className="spin" /> : airbnb ? "Publish review" : "Save rating"}</button><button className="ios-btn ghost" disabled={busy} onClick={() => setConfirm(false)}>Keep editing</button></div>
          </> : <div className="row">
            <button className="ios-btn" disabled={!ready} onClick={() => setConfirm(true)}>{airbnb ? "Submit review" : "Submit rating"}</button>
            <button className="ios-btn ghost" onClick={() => { setOpen(false); setConfirm(false); }}>Cancel</button>
          </div>}
        </div>
      )}
    </article>
  );
}

/** Same filling-in as the server (lib/reviews fillTemplate), for the quick-reply buttons. */
function fill(body: string, r: { guest_name: string | null; property: string | null; platform: string | null }) {
  const first = (r.guest_name ?? "").trim().split(/\s+/)[0] ?? "";
  return (first ? body : body.replace(/,\s*\{(first_name|guest_name)\}\s*,/g, "")).replace(/\{first_name\}/g, first).replace(/\{guest_name\}/g, (r.guest_name ?? "").trim())
    .replace(/\{listing\}/g, r.property ?? "our place").replace(/\{site\}/g, site(r.platform)[0])
    .replace(/[ \t]+([,.!?])/g, "$1").replace(/,(\s*,)+/g, ",").replace(/,([!.?])/g, "$1").replace(/[ \t]{2,}/g, " ").trim();
}

type AutoData = { settings: { auto_on: boolean; min_rating: number; delay_minutes: number; sites: string[]; enabled_at: string | null; updated_by: string | null; updated_at: string | null };
  templates: (Tpl & { auto: boolean; used: number; last_used: string | null })[]; canEdit: boolean };
const DELAY: [number, string][] = [[0, "Straight away"], [60, "1 hour"], [180, "3 hours"], [720, "12 hours"], [1440, "24 hours"]];
const FIELDS: [string, string][] = [["{first_name}", "First name"], ["{guest_name}", "Full name"], ["{listing}", "Listing"], ["{site}", "Booking site"]];
const EXAMPLE = { guest_name: "Olivia Brown", property: "Harbour View Flat", platform: "airbnb" };

/** The Auto-replies section: turn automatic replies on/off, choose which reviews get one, and write the templates. */
function AutoReplies({ admin, changed }: { admin: boolean; changed: () => void }) {
  const [d, setD] = useState<AutoData | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<{ id: string | null; name: string; body: string; auto: boolean } | null>(null);
  const [del, setDel] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { api<AutoData>("/api/reviews/auto").then(setD).catch((e) => setErr(e.message)); }, []);
  const can = admin && !!d?.canEdit;

  async function save(body: Record<string, unknown>, note: string) {
    setBusy(true); setErr(""); setMsg("");
    try { setD(await api<AutoData>("/api/reviews/auto", { method: "PUT", body })); setMsg(note); changed(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function saveTpl() {
    if (!edit) return;
    setBusy(true); setErr(""); setMsg("");
    try {
      setD(await api<AutoData>(edit.id ? `/api/reviews/templates/${edit.id}` : "/api/reviews/templates", { method: edit.id ? "PUT" : "POST", body: { name: edit.name, body: edit.body, auto: edit.auto } }));
      setEdit(null); setMsg("Template saved."); changed();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function removeTpl(id: string) {
    setBusy(true); setErr(""); setMsg("");
    try { setD(await api<AutoData>(`/api/reviews/templates/${id}`, { method: "DELETE" })); setDel(null); setMsg("Template deleted."); changed(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  function insert(tag: string) {
    if (!edit) return;
    const el = area.current; const at = el?.selectionStart ?? edit.body.length; const end = el?.selectionEnd ?? at;
    const body = edit.body.slice(0, at) + tag + edit.body.slice(end);
    setEdit({ ...edit, body });
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + tag.length, at + tag.length); });
  }

  if (!d) return err ? <p className="callout">{err}</p> : <p className="muted">Loading…</p>;
  const s = d.settings;
  const autoCount = d.templates.filter((x) => x.auto).length;
  return (
    <div className="rv-auto-page">
      {!can && <p className="callout small">Only an admin can change automatic replies. You can still use the templates when replying.</p>}
      {err && <p className="callout">{err}</p>}
      {msg && <p className="callout ok" role="status">{msg}</p>}

      <section className="ios-card">
        <div className="rv-switch">
          <div className="grow"><b>Reply to reviews automatically</b>
            <span className="muted small">{s.auto_on && s.enabled_at ? `On since ${new Date(s.enabled_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}${s.updated_by ? ` (turned on by ${s.updated_by})` : ""}. New reviews that match get a reply from your templates.` : "Off. Reviews wait for you to reply."}</span></div>
          <button role="switch" aria-checked={s.auto_on} aria-label="Reply to reviews automatically" className={`rv-toggle${s.auto_on ? " on" : ""}`} disabled={!can || busy}
            onClick={() => save({ auto_on: !s.auto_on }, s.auto_on ? "Automatic replies are off." : "Automatic replies are on. Only reviews written from now on are answered.")}><span /></button>
        </div>
        <div className="rv-set">
          <span className="small"><b>Which reviews</b></span>
          <span className="ios-seg">
            <button disabled={!can || busy} aria-pressed={s.min_rating === 5} onClick={() => save({ min_rating: 5 }, "Saved: only 5★ reviews get an automatic reply.")}>5★ only</button>
            <button disabled={!can || busy} aria-pressed={s.min_rating === 4} onClick={() => save({ min_rating: 4 }, "Saved: 4★ and 5★ reviews get an automatic reply.")}>4★ and 5★</button>
          </span>
        </div>
        <div className="rv-set">
          <span className="small"><b>Wait before replying</b><br /><span className="muted">Time to step in and write your own</span></span>
          <select value={s.delay_minutes} disabled={!can || busy} onChange={(e) => save({ delay_minutes: Number(e.target.value) }, "Saved.")}>
            {DELAY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div className="rv-set">
          <span className="small"><b>Reply on</b></span>
          <span className="rv-sites">{Object.entries(SITE).map(([k, [l]]) => (
            <label key={k} className="small"><input type="checkbox" disabled={!can || busy} checked={s.sites.includes(k)}
              onChange={(e) => save({ sites: e.target.checked ? [...s.sites, k] : s.sites.filter((x) => x !== k) }, "Saved.")} /> {l}</label>))}</span>
        </div>
        <div className="rv-rules small">
          <b>Always left for you to answer yourself:</b>
          <ul>
            <li>Ratings below {s.min_rating === 5 ? "5★" : "4★"}</li>
            <li>Any review with a score of 3★ or less (for example cleanliness)</li>
            <li>Reviews where the guest left you a private note</li>
            <li>Reviews written before automatic replies were turned on</li>
          </ul>
          <span className="muted">Replies are public and can&apos;t be edited or deleted, so check your templates carefully.</span>
        </div>
      </section>

      <section className="ios-card">
        <div className="row" style={{ alignItems: "center" }}>
          <div className="grow"><b>Templates</b><span className="muted small" style={{ display: "block" }}>{autoCount} used for automatic replies, taking turns so replies vary. All of them appear as quick replies on each review.</span></div>
          {can && !edit && <button className="ios-btn" onClick={() => setEdit({ id: null, name: "", body: "", auto: true })}>Add template</button>}
        </div>
        {edit && !edit.id && <TplForm edit={edit} setEdit={setEdit} save={saveTpl} busy={busy} insert={insert} area={area} />}
        {d.templates.length === 0 && !edit && <p className="muted small">No templates yet.</p>}
        <div className="rv-tpl-list">
          {d.templates.map((tp) => edit?.id === tp.id ? <TplForm key={tp.id} edit={edit} setEdit={setEdit} save={saveTpl} busy={busy} insert={insert} area={area} /> : (
            <div key={tp.id} className="rv-tpl">
              <div className="row" style={{ alignItems: "center" }}>
                <b className="grow">{tp.name}</b>
                {tp.auto ? <span className="ios-pill rv-auto">Automatic</span> : <span className="ios-pill">Quick reply only</span>}
              </div>
              <p>{tp.body}</p>
              <span className="muted small">Example: “{fill(tp.body, EXAMPLE)}”{tp.used ? ` · Sent automatically ${tp.used} time${tp.used === 1 ? "" : "s"}` : ""}</span>
              {can && (del === tp.id ? <div className="row"><span className="small">Delete “{tp.name}”?</span><button className="ios-btn danger" disabled={busy} onClick={() => removeTpl(tp.id)}>Delete</button><button className="ios-btn ghost" onClick={() => setDel(null)}>Keep</button></div>
                : <div className="row"><button className="ios-btn ghost" disabled={!!edit} onClick={() => setEdit({ id: tp.id, name: tp.name, body: tp.body, auto: tp.auto })}>Edit</button><button className="ios-btn ghost" disabled={!!edit} onClick={() => setDel(tp.id)}>Delete</button></div>)}
            </div>))}
        </div>
      </section>
    </div>
  );
}

function TplForm({ edit, setEdit, save, busy, insert, area }: {
  edit: { id: string | null; name: string; body: string; auto: boolean }; setEdit: (e: { id: string | null; name: string; body: string; auto: boolean } | null) => void;
  save: () => void; busy: boolean; insert: (tag: string) => void; area: React.RefObject<HTMLTextAreaElement | null>;
}) {
  return (
    <div className="rv-tpl rv-write">
      <label className="small"><span><b>Name</b> (only you see this)</span><input type="text" maxLength={60} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Warm thank you" /></label>
      <label className="small"><span><b>Reply</b></span><textarea ref={area} rows={4} maxLength={2000} value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} placeholder="Thank you so much, {first_name}! We're delighted you enjoyed {listing}." /></label>
      <div className="rv-tpls"><span className="muted small">Add a detail:</span>{FIELDS.map(([tag, l]) => <button key={tag} type="button" onClick={() => insert(tag)}>{l}</button>)}</div>
      {edit.body.trim() && <span className="muted small">Example: “{fill(edit.body, EXAMPLE)}”</span>}
      <label className="small rv-check"><input type="checkbox" checked={edit.auto} onChange={(e) => setEdit({ ...edit, auto: e.target.checked })} /> Use for automatic replies</label>
      <div className="row"><button className="ios-btn" disabled={busy || !edit.name.trim() || !edit.body.trim()} onClick={save}>{busy ? <span className="spin" /> : "Save template"}</button><button className="ios-btn ghost" disabled={busy} onClick={() => setEdit(null)}>Cancel</button></div>
    </div>
  );
}

const langName = (code: string) => { try { return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code; } catch { return code || "another language"; } };

/** A review in English: the translation when it was written in another language, with the original a tap away. */
function Said({ text, en, lang, plain }: { text: string; en?: string | null; lang?: string | null; plain?: boolean }) {
  const [orig, setOrig] = useState(false);
  if (!en) return <p className={plain ? undefined : "rv-text"}>{text}</p>;
  return <>
    <p className={plain ? undefined : "rv-text"}>{orig ? text : en}</p>
    <p className="muted small rv-tr">{orig ? `Original (${langName(lang ?? "")})` : `Translated from ${langName(lang ?? "")}`} · <button type="button" className="linkish small" onClick={() => setOrig(!orig)}>{orig ? "Show English" : "Show original"}</button></p>
  </>;
}
