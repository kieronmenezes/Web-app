"use client";
import { useEffect, useState } from "react";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";

type Row = {
  id: string; name: string; is_owner: boolean; plan_status: string; trial_ends_at: string | null; period_ends_at: string | null; cancel_at: string | null;
  created_at: string; listings: number; all_properties: number; team: number; reports_30d: number; admin_email: string | null; admin_name: string | null;
  subdomain: string | null; own_database: boolean; interest: string[]; plan_tier: string | null; price: number;
};
const STATUS: Record<string, [string, string]> = {
  trialing: ["Free trial", "s-troubleshooting"], active: ["Paying", "s-fixed"], past_due: ["Payment overdue", "s-escalated"],
  canceled: ["Cancelled", "sev-routine"], unpaid: ["Unpaid", "s-escalated"], incomplete: ["No card added", "sev-routine"], incomplete_expired: ["No card added", "sev-routine"],
};
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "–");

export default function OwnerPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="wide">{me.is_owner && me.is_admin ? <Owner /> : <p className="callout">This page is only for TrustiHost.</p>}</div></main>}</StaffGate>;
}

function Owner() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [waitlist, setWaitlist] = useState<{ plan: string; name: string; email: string; company: string; listings: number | null; created_at: string }[]>([]);
  const [err, setErr] = useState("");
  const [demos, setDemos] = useState<{ id: string; name: string; email: string; phone: string; company: string; listings: number | null; best_time: string; message: string; created_at: string }[]>([]);
  useEffect(() => { api<{ accounts: Row[]; waitlist: typeof waitlist; demos: typeof demos }>("/api/owner/accounts").then((d) => { setRows(d.accounts); setWaitlist(d.waitlist); setDemos(d.demos ?? []); }).catch((e) => setErr(e.message)); }, []);
  if (err) return <p className="callout">{err}</p>;
  if (!rows) return <p className="muted">Loading…</p>;
  const hosts = rows.filter((r) => !r.is_owner);
  const paying = hosts.filter((r) => r.plan_status === "active" || r.plan_status === "past_due");
  const trials = hosts.filter((r) => r.plan_status === "trialing");
  const mrr = paying.reduce((t, r) => t + Math.max(1, r.listings) * r.price, 0) / 100;
  const pipeline = trials.reduce((t, r) => t + Math.max(1, r.listings) * r.price, 0) / 100;
  return (<>
    <div className="field" style={{ gap: 4 }}><span className="label">TrustiHost owner</span><h1>Hosts</h1></div>
    <div className="kpis">
      <div className="kpi"><b>{hosts.length}</b><span>Host accounts</span></div>
      <div className="kpi"><b>{paying.length}</b><span>Paying</span></div>
      <div className="kpi"><b>{trials.length}</b><span>On free trial</span></div>
      <div className="kpi"><b>£{mrr.toFixed(2)}</b><span>Monthly revenue</span></div>
      <div className="kpi"><b>£{pipeline.toFixed(2)}</b><span>Monthly, if trials convert</span></div>
    </div>
    <div className="kpis">{["cleaning", "connect", "channels"].map((k) => {
      const name = k === "cleaning" ? "Cleaning Portal" : k === "connect" ? "Host Connect" : "Channel Manager";
      return <div className="kpi" key={k}><b>{hosts.filter((h) => h.interest?.includes(k)).length}</b><span>Hosts interested in {name}</span></div>;
    })}</div>
    <p className="muted small">Revenue is estimated from listings shown to guests (minimum 1 each). Stripe has the exact figures, refunds and VAT.</p>
    {hosts.length === 0 ? <div className="empty">No hosts have signed up yet. Share <b>/hosts</b> on your website to get the first ones.</div> : (
      <div className="panel scroll-x" style={{ padding: 0 }}>
        <table className="table">
          <thead><tr><th>Host</th><th>Plan</th><th>Listings</th><th>Team</th><th>Reports (30 days)</th><th>Signed up</th></tr></thead>
          <tbody>{hosts.map((r) => {
            const [label, cls] = STATUS[r.plan_status] ?? [r.plan_status, "sev-routine"];
            return (
              <tr key={r.id}>
                <td><b>{r.name}</b><div className="muted small">{r.admin_name}{r.admin_email ? ` · ${r.admin_email}` : ""}</div><div className="muted small mono">{r.subdomain ?? "no address"} · {r.own_database ? "own database" : "shared database"}</div></td>
                <td><span className={`pill ${cls}`}>{label}</span>
                  <div className="muted small">{r.plan_status === "trialing" ? `Trial ends ${day(r.trial_ends_at)}` : r.cancel_at ? `Ends ${day(r.cancel_at)}` : (r.plan_status === "active" || r.plan_status === "past_due") && r.period_ends_at ? `Renews ${day(r.period_ends_at)}` : ""}</div></td>
                <td>{r.listings}{r.all_properties > r.listings ? <span className="muted small"> (+{r.all_properties - r.listings} hidden)</span> : null}<div className="muted small">{r.plan_tier ? r.plan_tier[0].toUpperCase() + r.plan_tier.slice(1) : "Launch"} · £{(Math.max(1, r.listings) * r.price / 100).toFixed(2)}/mo</div></td>
                <td>{r.team}</td><td>{r.reports_30d}{r.interest?.length ? <div className="muted small">Wants: {r.interest.map((k) => k === "connect" ? "Host Connect" : k === "channels" ? "Channel Manager" : "Cleaning").join(", ")}</div> : null}</td><td>{day(r.created_at)}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    )}
    <DemoBooking />
    <section className="panel">
      <h3>Demo requests · {demos.length}</h3>
      {demos.length === 0 ? <p className="muted small">Nobody yet. People who fill in &quot;Book a demo&quot; on the website appear here, and your admins with alerts on get a text.</p> : (
        <div className="scroll-x"><table className="table"><thead><tr><th>Name</th><th>Contact</th><th>Business</th><th>Listings</th><th>Best time</th><th>Message</th><th>Asked</th></tr></thead>
          <tbody>{demos.map((d) => <tr key={d.id}><td>{d.name}</td><td><a href={`mailto:${d.email}`}>{d.email}</a>{d.phone && <><br /><a href={`tel:${d.phone}`}>{d.phone}</a></>}</td><td>{d.company || "–"}</td><td>{d.listings ?? "–"}</td><td>{d.best_time || "–"}</td><td style={{ maxWidth: 260 }}>{d.message || "–"}</td><td>{day(d.created_at)}</td></tr>)}</tbody></table></div>
      )}
    </section>
    <section className="panel">
      <h3>Starter waitlist · {waitlist.length}</h3>
      {waitlist.length === 0 ? <p className="muted small">Nobody yet. People who tap &quot;Join the waitlist&quot; on the Starter package appear here.</p> : (
        <div className="scroll-x"><table className="table"><thead><tr><th>Name</th><th>Email</th><th>Business</th><th>Listings</th><th>Joined</th></tr></thead>
          <tbody>{waitlist.map((w) => <tr key={w.email + w.plan}><td>{w.name}</td><td>{w.email}</td><td>{w.company || "–"}</td><td>{w.listings ?? "–"}</td><td>{day(w.created_at)}</td></tr>)}</tbody></table></div>
      )}
    </section>
  </>);
}

/** Where the TrustiHost owner pastes their Calendly link, so visitors can book demos in their free slots. */
function DemoBooking() {
  const [url, setUrl] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ calendlyUrl: string }>("/api/owner/site").then((d) => { setUrl(d.calendlyUrl); setSaved(d.calendlyUrl); }).catch((e) => setErr(e.message)); }, []);
  async function save(value: string) {
    setBusy(true); setErr(""); setMsg("");
    try {
      const d = await api<{ calendlyUrl: string }>("/api/owner/site", { method: "PUT", body: { calendlyUrl: value } });
      setUrl(d.calendlyUrl); setSaved(d.calendlyUrl);
      setMsg(d.calendlyUrl ? "Saved. Visitors can now book a demo in your free times." : "Booking calendar switched off. Visitors see the request form instead.");
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <section className="panel">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h3>Demo booking calendar</h3>
        <span className={`badge ${saved ? "s-fixed" : "sev-routine"}`}>{saved === null ? "…" : saved ? "On" : "Off"}</span>
      </div>
      <p className="muted small">Paste your Calendly link. The website&apos;s demo section then shows your free dates and times, and bookings go straight into your Outlook calendar with a Teams or Zoom link if you&apos;ve set one up in Calendly.</p>
      <form className="row" style={{ gap: 8, alignItems: "flex-end" }} onSubmit={(e) => { e.preventDefault(); save(url); }}>
        <div className="field grow" style={{ minWidth: 240 }}><label htmlFor="cal-url">Calendly link</label>
          <input id="cal-url" type="url" inputMode="url" placeholder="https://calendly.com/your-name/30min" value={url} onChange={(e) => setUrl(e.target.value)} /></div>
        <button className="btn primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        {saved && <button type="button" className="btn" disabled={busy} onClick={() => save("")}>Turn off</button>}
        {saved && <a className="btn" href="/#demo" target="_blank" rel="noopener">View on website</a>}
      </form>
      {msg && <p className="callout ok">{msg}</p>}
      {err && <p className="callout">{err}</p>}
      <details className="small">
        <summary>How to get your Calendly link</summary>
        <ol>
          <li>Go to calendly.com and sign up free with your Microsoft (Outlook) account.</li>
          <li>When asked, connect your Outlook calendar, so Calendly hides times you&apos;re busy and adds new bookings to it.</li>
          <li>Under <b>Availability</b>, set the days and hours you&apos;re free for demos.</li>
          <li>Create an event type, e.g. &quot;TrustiHost demo&quot;, 30 minutes. Under <b>Location</b>, choose Microsoft Teams or Zoom.</li>
          <li>Click <b>Copy link</b> on that event and paste it above.</li>
        </ol>
      </details>
    </section>
  );
}
