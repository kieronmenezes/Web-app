"use client";
import { promptBox } from "@/lib/dialog";
import { use, useCallback, useEffect, useRef, useState } from "react";
import Header from "@/components/Header";
import { api, ago, poll, savedReports, saveReport, ticket, STATUS_LABEL, type VideoItem } from "@/components/client";
import Videos from "@/components/Videos";
import { RTL } from "@/lib/languages";

type Msg = { id: string; role: string; at: string; who: string | null; text: string };
type Issue = {
  id: string; ref: number; property: string; category: string; title: string; description: string; status: string; severity: string;
  aiPending: boolean; textUpdates?: boolean; lang: string; guestName: string; entryPermission: string | null; availability: string | null; technician: string | null;
  fixNote: string | null; rating: number | null; ratingComment: string | null; aiSuggestsEscalation: boolean; createdAt: string;
  contactPhone: string | null; emergencyPhone: string | null;
  photos: { id: string; kind: string; url: string }[]; videos: VideoItem[]; messages: Msg[];
};

const TRACK: [string, string][] = [["troubleshooting", "AI help"], ["escalated", "In queue"], ["assigned", "Assigned"], ["on_the_way", "On the way"], ["fixed", "Fixed"]];

function readToken(id: string) {
  const fromHash = new URLSearchParams(window.location.hash.slice(1)).get("t");
  if (fromHash) return fromHash;
  return savedReports().find((r) => r.id === id)?.token ?? null;
}

export default function IssuePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [token, setToken] = useState<string | null>(null);
  const [issue, setIssue] = useState<Issue | null>(null);
  const [err, setErr] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionErr, setActionErr] = useState("");
  const [escalating, setEscalating] = useState(false);
  const [entry, setEntry] = useState("");
  const [when, setWhen] = useState("");
  const [phone, setPhone] = useState("");
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [copied, setCopied] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const lastCount = useRef(0);

  const load = useCallback(async (tok: string | null = token) => {
    if (!tok) return;
    try {
      const d = await api<{ issue: Issue }>(`/api/issues/${id}`, { token: tok });
      setIssue(d.issue); setErr("");
      saveReport({ id, token: tok, title: d.issue.title, property: d.issue.property, ref: d.issue.ref, at: new Date(d.issue.createdAt).getTime() });
    } catch (e) { setErr((e as Error).message); }
  }, [id, token]);

  useEffect(() => {
    const t = readToken(id);
    setToken(t);
    if (!t) setErr("This link is missing its access code. Open the report from the device you reported it on, or use the full link you saved.");
    else load(t);
    try { setPhone(localStorage.getItem("th_phone") || ""); } catch {}
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => (token ? poll(() => load(), issue?.aiPending ? 2500 : 5000) : undefined), [token, load, issue?.aiPending]);

  useEffect(() => {
    const n = (issue?.messages.length ?? 0) + (issue?.aiPending ? 1 : 0);
    if (n > lastCount.current && lastCount.current > 0) endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    lastCount.current = n;
  }, [issue]);

  async function act(path: string, body?: unknown) {
    setBusy(true); setActionErr("");
    try { await api(`/api/issues/${id}/${path}`, { token, body: body ?? {} }); await load(); return true; }
    catch (e) { setActionErr((e as Error).message); return false; }
    finally { setBusy(false); }
  }
  async function send() {
    const t = text.trim(); if (!t) return;
    setText("");
    if (!(await act("messages", { text: t }))) setText(t);
  }
  async function copyLink() {
    const url = `${window.location.origin}/i/${id}#t=${token}`;
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { void promptBox("Copy this link", url, { ok: "Done", cancel: "Close" }); }
  }

  if (err && !issue) return (<><Header /><main className="wrap"><div className="col"><p className="callout">{err}</p><a className="btn" href="/report">Go to the start page</a></div></main></>);
  if (!issue) return (<><Header /><main className="wrap"><div className="col"><p className="muted">Loading your report…</p></div></main></>);

  const closed = issue.status === "fixed" || issue.status === "resolved";
  const at = TRACK.findIndex(([k]) => k === issue.status);
  const dir = RTL.has(issue.lang) ? "rtl" : "auto";
  const reportPhotos = issue.photos.filter((p) => p.kind === "report");
  const fixPhotos = issue.photos.filter((p) => p.kind === "fix");
  const lastAi = [...issue.messages].reverse().find((m) => m.role === "ai");

  return (
    <>
      <Header />
      <main className="wrap">
        <div className="col">
          <a className="btn small" href="/report" style={{ alignSelf: "flex-start" }}>← Report something else</a>
          {!closed && (issue.textUpdates
            ? <p className="callout ok">You can close this page. We&apos;ve texted you a link to it, so you can come back for updates and message the team here.</p>
            : <p className="callout">Keep this page open, or copy the link below to come back later. Want updates by text? Add your mobile number when you send it to the team.</p>)}
          <section className="panel">
            <div className="row">
              <span className="mono muted">{ticket(issue.ref)}</span>
              <span className="muted">{issue.property}</span>
              <span className="muted">{issue.category}</span>
              <span className={`pill s-${issue.status}`} style={{ marginLeft: "auto" }}>{STATUS_LABEL[issue.status]}</span>
            </div>
            <h2>{issue.title}</h2>
            {issue.status === "resolved" ? <p className="callout ok">Fixed with the assistant&apos;s help. Glad it&apos;s sorted.</p> : (
              <ol className="track" aria-label="Progress">
                {TRACK.map(([k, label], n) => <li key={k} className={n < at || issue.status === "fixed" ? "done" : n === at ? "now" : ""}>{label}</li>)}
              </ol>
            )}
            {issue.technician && !closed && <p><b>{issue.technician}</b> from the maintenance team is handling this.</p>}
            {reportPhotos.length > 0 && <div className="photos">{reportPhotos.map((p, i) => <a key={p.id} className="ph" href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={`Your photo ${i + 1}`} /></a>)}</div>}
            <Videos videos={issue.videos ?? []} label="Your video" />
            <div className="row small muted">
              <span>Keep this link to check progress later:</span>
              <button className="btn small" onClick={copyLink}>{copied ? "Link copied" : "Copy link"}</button>
            </div>
          </section>

          {issue.status === "troubleshooting" && !issue.aiPending && lastAi && !escalating && (
            <section className="panel" style={{ gap: 10 }}>
              {issue.aiSuggestsEscalation ? <p className="callout">The assistant recommends sending this to the maintenance team.</p> : <p className="muted">Did that solve it?</p>}
              <div className="decide">
                <button className="btn good" disabled={busy} onClick={() => act("resolve")}>Yes, it&apos;s fixed</button>
                <button className="btn warn" disabled={busy} onClick={() => setEscalating(true)}>Still broken: get a technician</button>
              </div>
            </section>
          )}

          {issue.status === "troubleshooting" && escalating && (
            <section className="panel">
              <h3>Before we send a technician</h3>
              <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="flabel" style={{ fontWeight: 600, marginBottom: 6 }}>Can a technician come in if you&apos;re out?</legend>
                {[["yes", "Yes, they can come in if I'm out"], ["call", "Call or message me first"], ["present", "Only when I'm there"]].map(([v, l]) => (
                  <label key={v} className="check"><input type="radio" name="entry" value={v} checked={entry === v} onChange={() => setEntry(v)} /> {l}</label>
                ))}
              </fieldset>
              <div className="field"><label htmlFor="when">When suits you?</label>
                <input id="when" type="text" maxLength={300} value={when} onChange={(e) => setWhen(e.target.value)} placeholder="e.g. Any time today, or after 4pm. Out 10am–2pm." /></div>
              <div className="field"><label htmlFor="ph">Mobile number <span className="muted">(so they can call ahead)</span></label>
                <input id="ph" type="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <button className="btn" onClick={() => setEscalating(false)}>Back</button>
                <button className="btn warn" disabled={busy || !entry || !when.trim()} onClick={async () => { if (await act("escalate", { entry, availability: when, phone })) setEscalating(false); }}>Send to maintenance</button>
              </div>
            </section>
          )}

          {(issue.entryPermission || issue.availability) && !closed && (
            <section className="panel" style={{ gap: 8 }}>
              <h3>Your access details</h3>
              <dl className="facts"><dt>Entry</dt><dd>{issue.entryPermission}</dd><dt>When suits</dt><dd>{issue.availability}</dd></dl>
            </section>
          )}

          {issue.status === "fixed" && (
            <section className="panel">
              <h3>What the technician did</h3>
              {issue.fixNote && <p style={{ whiteSpace: "pre-wrap" }}>{issue.fixNote}</p>}
              {fixPhotos.length > 0 && <div className="photos">{fixPhotos.map((p, i) => <a key={p.id} className="ph" href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={`After photo ${i + 1}`} /><span className="tag">After</span></a>)}</div>}
            </section>
          )}

          {closed && (
            <section className="panel">
              {issue.rating ? (<>
                <h3>Thanks for your rating</h3>
                <div className="stars" aria-label={`${issue.rating} out of 5 stars`}>{[1, 2, 3, 4, 5].map((n) => <span key={n} style={{ fontSize: "1.6rem", color: n <= issue.rating! ? "var(--amber)" : "var(--line)" }}>★</span>)}</div>
                {issue.ratingComment && <p className="muted">“{issue.ratingComment}”</p>}
              </>) : (<>
                <h3>How did we do?</h3>
                <div className="stars" role="radiogroup" aria-label="Rating">
                  {[1, 2, 3, 4, 5].map((n) => <button key={n} role="radio" aria-checked={stars === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} className={n <= stars ? "on" : ""} onClick={() => setStars(n)}>★</button>)}
                </div>
                <textarea aria-label="Comment" maxLength={1000} style={{ minHeight: 70 }} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Anything to add? (optional)" />
                <button className="btn primary" disabled={!stars || busy} onClick={() => act("rate", { rating: stars, comment })}>Send rating</button>
              </>)}
              <button className="btn small" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={() => act("reopen")}>It&apos;s broken again: reopen</button>
            </section>
          )}

          {actionErr && <p className="callout">{actionErr}</p>}
          {!closed && issue.emergencyPhone && <p className="small muted">Urgent and can&apos;t wait? Call <a href={`tel:${issue.emergencyPhone.replace(/[^+0-9]/g, "")}`}>{issue.emergencyPhone}</a>. For gas, smoke or fire, leave the property and call 999.</p>}

          <section className="panel">
            <h3>{issue.status === "troubleshooting" ? "Troubleshooting" : "Chat with maintenance"}</h3>
            <div className="chat" aria-live="polite">
              <div className="msg me" dir={dir}><div className="who">You · report</div>{issue.description}</div>
              {issue.messages.map((m) => {
                if (m.role === "system") return <div key={m.id} className="msg sys" dir={dir}>{m.text} · {ago(m.at)}</div>;
                const cls = m.role === "guest" ? "me" : m.role === "ai" ? "ai" : "staff";
                const who = m.role === "guest" ? "You" : m.role === "ai" ? "TrustiHost assistant" : `${m.who} · Maintenance`;
                return <div key={m.id} className={`msg ${cls}`} dir={dir}><div className="who">{who}</div>{m.text}</div>;
              })}
              {issue.aiPending && <div className="msg ai"><div className="who">TrustiHost assistant</div><span className="row" style={{ gap: 8 }}><span className="spin" /> Looking at your report…</span></div>}
              <div ref={endRef} />
            </div>
            {!closed && (
              <div className="composer">
                <div className="grow">
                  <textarea aria-label="Message" rows={1} maxLength={2000} dir={dir} value={text} onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
                    placeholder={issue.status === "troubleshooting" ? "Tell the assistant what happened…" : "Message the maintenance team…"} />
                </div>
                <button className="btn primary" disabled={busy || issue.aiPending || !text.trim()} onClick={send}>Send</button>
              </div>
            )}
          </section>
        </div>
      </main>
    </>
  );
}
