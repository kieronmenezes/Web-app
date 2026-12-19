"use client";
import { alertBox, confirmBox, promptBox } from "@/lib/dialog";
import { useCallback, useEffect, useState } from "react";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";
import { PORTALS } from "@/lib/portals";

type Usage = { reports30: number; aiSolved30: number; fixed30: number; cleansDone30: number; cleansUpcoming: number; calendars: number; bookings30: number; upcomingBookings: number; lastActivity: string | null };
type Host = {
  id: string; name: string; is_owner: boolean; plan_status: string; plan_tier: string | null; billing_interval: string; trial_ends_at: string | null; period_ends_at: string | null;
  cancel_at: string | null; created_at: string; listings: number; all_properties: number; team: number; cleaners: number; admin_email: string | null; admin_name: string | null;
  admin_phone: string | null; subdomain: string | null; db_name: string | null; interest: string[]; perListing: number; billed: number; monthly: number; usage: Usage;
};
type Demo = { id: string; name: string; email: string; phone: string; company: string; listings: number | null; best_time: string; message: string; created_at: string };
type CalDemo = { start: string; end: string; name: string; email: string; status: string; joinUrl: string | null; answers: { q: string; a: string }[] };
type Metrics = {
  totals: { mrr: number; arr: number; pipeline: number; customers: number; paying: number; trials: number; ended: number; noCard: number; listingsAll: number; listingsPaying: number; arpa: number; conversion: number | null; newLast30: number; yearly: number };
  tools: { maintenance: { hosts: number; reports30: number; aiSolved30: number; fixed30: number }; cleaning: { hosts: number; done30: number; upcoming: number }; channels: { hosts: number; calendars: number; bookings30: number; upcoming: number }; own: Usage | null };
  signups: { month: string; count: number }[];
  byPlan: { key: string; name: string; hosts: number; listings: number; monthly: number }[];
  money: { months: { month: string; pence: number }[]; last30: number; thisMonth: number } | null;
  moneyError?: string | null;
  hosts: Host[]; demos: Demo[]; waitlist: { plan: string; name: string; email: string; company: string; listings: number | null; created_at: string }[];
  calendly: { connected: boolean; error?: string; demos: CalDemo[] };
  repull: { key: { source: string; hint: string; style: "new" | "older" } | null; keyListings: number | null; keyError: string | null; hostWorkspaces: number; on: number; paid: number; paused: number; costUsd: number; costGbp: number; fxRate: number; fxLive: boolean; capError: string | null;
    hosts: { id: string; name: string; is_owner: boolean; repull_on: number | null; repull_slots: number | null; repull_paused: number; repull_cap_error: string | null; repull_slots_at: string | null }[] } | null;
};

const STATUS: Record<string, [string, string]> = {
  free: ["Free", "s-fixed"],
  trialing: ["Free trial", "s-troubleshooting"], active: ["Paying", "s-fixed"], past_due: ["Payment overdue", "s-escalated"],
  canceled: ["Cancelled", "sev-routine"], unpaid: ["Unpaid", "s-escalated"], incomplete: ["No card added", "sev-routine"], incomplete_expired: ["No card added", "sev-routine"],
};
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "–");
const when = (d: string) => new Date(d).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const ago = (d: string | null) => {
  if (!d) return "Never";
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 86400000);
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 30 ? `${days} days ago` : day(d);
};
const money = (pence: number) => "£" + (pence / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const short = (pence: number) => "£" + Math.round(pence / 100).toLocaleString("en-GB");
const monthName = (m: string) => new Date(m + "-01T00:00:00Z").toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
const planName = (k: string | null) => (k ? k[0].toUpperCase() + k.slice(1) : "Pro");
const isPaying = (h: Host) => h.plan_status === "active" || h.plan_status === "past_due";

export default function OwnerPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="wide">{me.is_owner && me.is_admin ? <Owner /> : <p className="callout">This page is only for TrustiHost.</p>}</div></main>}</StaffGate>;
}

type Tab = "overview" | "customers" | "demos" | "waitlist" | "errors";

function Owner() {
  const [m, setM] = useState<Metrics | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<Tab>("overview");
  // How many errors need a look: shown on the Errors tab.
  const [errCount, setErrCount] = useState<number | null>(null);
  useEffect(() => { api<{ errors: unknown[] }>("/api/owner/errors").then((r) => setErrCount(r.errors.length)).catch(() => {}); }, []);
  // Try twice: a phone waking up or a slow outside service can drop the first request ("Load failed").
  const load = () => { setErr(""); const get = () => api<Metrics>("/api/owner/metrics"); return get().catch(() => new Promise((r) => setTimeout(r, 1500)).then(get)).then(setM)
    .catch((e) => setErr(/load failed|failed to fetch|network/i.test(e.message) ? "The Owner Portal took too long to load. Press Refresh to try again." : e.message)); };
  useEffect(() => { load(); const h = location.hash.slice(1) as Tab; if (["overview", "customers", "demos", "waitlist", "errors"].includes(h)) setTab(h); }, []);
  const go = (t: Tab) => { setTab(t); history.replaceState(null, "", `#${t}`); };
  if (err) return <div className="col" style={{ gap: 10 }}><p className="callout">{err}</p><button className="btn small" onClick={() => { setM(null); load(); }}>Refresh</button></div>;
  if (!m) return <p className="muted">Loading your figures…</p>;
  const upcoming = m.calendly.demos.filter((d) => new Date(d.start).getTime() > Date.now() && d.status === "active").length;
  const tabs: [Tab, string, number | null][] = [["overview", "Overview", null], ["customers", "Customers", m.totals.customers], ["demos", "Demos", m.demos.length + upcoming], ["waitlist", "Waitlist", m.waitlist.length], ["errors", "Errors", errCount]];
  return (<>
    <div className="own-head">
      <div className="field" style={{ gap: 4 }}><span className="label">TrustiHost owner</span><h1>Owner Portal</h1></div>
      <button className="btn small" onClick={() => { setM(null); load(); }}>Refresh</button>
    </div>
    <div className="own-tabs" role="tablist">
      {tabs.map(([k, label, n]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => go(k)}>{label}{n !== null && <em>{n}</em>}</button>)}
    </div>
    {tab === "overview" && <Overview m={m} go={go} upcoming={upcoming} />}
    {tab === "customers" && <><Charging hosts={m.hosts.filter((h) => !h.is_owner)} reload={load} /><ListingReviews reload={load} /><Customers hosts={m.hosts.filter((h) => !h.is_owner)} reload={load} /></>}
    {tab === "demos" && <Demos m={m} />}
    {tab === "waitlist" && <Waitlist rows={m.waitlist} />}
    {tab === "errors" && <Errors onCount={setErrCount} />}
  </>);
}

function Overview({ m, go, upcoming }: { m: Metrics; go: (t: Tab) => void; upcoming: number }) {
  const t = m.totals;
  const interested = (k: string) => m.hosts.filter((h) => !h.is_owner && h.interest?.includes(k)).length;
  return (<>
    <section className="own-hero">
      <div>
        <span className="own-k">Monthly recurring revenue</span>
        <b className="own-big">{money(t.mrr)}</b>
        <span className="own-sub">{money(t.arr)} a year at today&apos;s rate · {t.paying} paying customer{t.paying === 1 ? "" : "s"}{t.yearly ? ` (${t.yearly} billed yearly)` : ""}</span>
      </div>
      <div className="own-hero-side">
        <div><span>If trials convert</span><b>+{money(t.pipeline)}</b><small>a month from {t.trials} trial{t.trials === 1 ? "" : "s"}</small></div>
        <div><span>Collected this month</span><b>{m.money ? money(m.money.thisMonth) : "–"}</b><small>{m.money ? `${money(m.money.last30)} in the last 30 days` : m.moneyError && m.moneyError !== "missing" ? "Couldn't read from Stripe" : "Stripe not connected"}</small></div>
      </div>
    </section>

    <div className="kpis">
      <Kpi v={t.paying} label="Paying customers" />
      <Kpi v={t.trials} label="On free trial" />
      <Kpi v={t.listingsPaying} label="Listings paid for" sub={`${t.listingsAll} listings across all hosts`} />
      <Kpi v={money(t.arpa)} label="Average per customer" sub="a month" />
      <Kpi v={t.conversion === null ? "–" : `${Math.round(t.conversion * 100)}%`} label="Trial to paid" sub={`${t.ended} cancelled or ended`} />
      <Kpi v={t.newLast30} label="New sign-ups" sub="last 30 days" />
    </div>

    {m.repull && <RepullPanel r={m.repull} />}

    <div className="own-grid">
      <section className="panel">
        <h3>Money collected</h3>
        <p className="muted small">Paid invoices in Stripe, by month (after any discounts, before Stripe&apos;s fees).</p>
        {m.money ? <ColumnChart data={m.money.months.map((x) => ({ label: monthName(x.month), value: x.pence }))} fmt={short} name="Money collected" />
          : m.moneyError && m.moneyError !== "missing"
            ? <p className="callout">The key is there, but reading payments from Stripe failed. Stripe said: <i>{m.moneyError.replace(/\.+$/, "")}</i>.
                {/api key|authenticat|permission|restricted/i.test(m.moneyError) ? <> Copy the whole <b>secret</b> key (sk_live_…) again from Stripe → Developers → API keys, update it in Vercel and redeploy.</> : <> Reload this page in a minute; if it keeps happening, check Stripe&apos;s status page.</>}</p>
            : <p className="callout">The site can&apos;t see a Stripe secret key yet. See <b>Payment at sign-up</b> below for exactly what it can see.</p>}
      </section>
      <section className="panel">
        <h3>New host sign-ups</h3>
        <p className="muted small">Accounts created each month, including ones that haven&apos;t added a card yet.</p>
        <ColumnChart data={m.signups.map((x) => ({ label: monthName(x.month), value: x.count }))} fmt={(n) => String(n)} name="Sign-ups" />
      </section>
    </div>

    <section className="panel">
      <h3>Revenue by package</h3>
      <div className="scroll-x"><table className="table">
        <thead><tr><th>Package</th><th>Paying hosts</th><th>Listings</th><th>Monthly revenue</th><th>Share</th></tr></thead>
        <tbody>{m.byPlan.map((p) => (
          <tr key={p.key}><td><b>{p.name}</b></td><td>{p.hosts}</td><td>{p.listings}</td><td>{money(p.monthly)}</td>
            <td><div className="own-meter" title={`${t.mrr ? Math.round((p.monthly / t.mrr) * 100) : 0}%`}><span style={{ width: `${t.mrr ? (p.monthly / t.mrr) * 100 : 0}%` }} /></div></td></tr>
        ))}</tbody>
      </table></div>
    </section>

    <h2 className="own-h2">How hosts use the tools <span className="muted small">last 30 days, all customers</span></h2>
    <div className="own-tools">
      <ToolCard name="Maintenance" hosts={m.tools.maintenance.hosts} of={t.customers} rows={[["Guest reports", m.tools.maintenance.reports30], ["Solved by AI", m.tools.maintenance.aiSolved30], ["Fixed by teams", m.tools.maintenance.fixed30]]} />
      <ToolCard name="Cleaning" hosts={m.tools.cleaning.hosts} of={t.customers} rows={[["Cleans finished", m.tools.cleaning.done30], ["Cleans coming up", m.tools.cleaning.upcoming]]} />
      <ToolCard name="Channel Manager" hosts={m.tools.channels.hosts} of={t.customers} rows={[["Calendars connected", m.tools.channels.calendars], ["New bookings", m.tools.channels.bookings30], ["Upcoming stays", m.tools.channels.upcoming]]} />
      {PORTALS.filter((p) => !p.live).map((p) => (
        <ToolCard key={p.key} name={p.name} soon hosts={interested(p.key)} of={t.customers} rows={[["Hosts asking for it", interested(p.key)]]} />
      ))}
    </div>

    <div className="own-grid">
      <button className="panel own-link" onClick={() => go("demos")}><h3>Demos</h3><p><b>{upcoming}</b> booked in Calendly coming up · <b>{m.demos.length}</b> call-back request{m.demos.length === 1 ? "" : "s"}</p><span>See demos →</span></button>
      <button className="panel own-link" onClick={() => go("customers")}><h3>Needs attention</h3>
        <p><b>{m.hosts.filter((h) => h.plan_status === "past_due").length}</b> payment overdue · <b>{t.noCard}</b> signed up without a card · <b>{m.hosts.filter((h) => !h.is_owner && h.cancel_at).length}</b> cancelling</p><span>See customers →</span></button>
    </div>
    <p className="muted small">Monthly revenue counts paying customers&apos; listings (minimum 1 each); yearly plans are shown as a twelfth of the yearly price. Stripe has the exact figures, refunds and VAT.</p>
  </>);
}

/** Listings switched on in Repull (what TrustiHost pays Repull for) against what each host pays TrustiHost for. */
function RepullPanel({ r }: { r: NonNullable<Metrics["repull"]> }) {
  const [open, setOpen] = useState(false);
  const gbp = (n: number, dp = 0) => "£" + n.toLocaleString("en-GB", { minimumFractionDigits: dp, maximumFractionDigits: dp });
  return (
    <section className="panel">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <h3 style={{ margin: 0 }}>Booking-site connection (Repull)</h3>
        <button className="ap-link small" onClick={() => setOpen(!open)}>{open ? "Hide hosts" : "By host"}</button>
      </div>
      <p className="muted small">TrustiHost switches each host&apos;s listings on or off in Repull to match what they pay for, every 30 minutes and whenever they change their listings in Billing.</p>
      <p className="small" style={{ margin: "6px 0 10px" }}>
        {r.key ? <>Key in use: <b style={{ fontFamily: "ui-monospace, monospace" }}>{r.key.hint}</b> ({r.key.style === "new" ? "new sk_live style" : "older style key"}), from the {r.key.source}.{" "}
          {r.keyError ? <span style={{ color: "#a32020" }}>Repull refused this key: {r.keyError}</span>
            : r.keyListings !== null ? <>Repull has <b>{r.keyListings}</b> active listing{r.keyListings === 1 ? "" : "s"} under it</> : null}
          {r.hostWorkspaces > 0 && <>, plus {r.hostWorkspaces} host workspace{r.hostWorkspaces === 1 ? "" : "s"} under the same key</>}.
          <span className="muted"> Match the first and last characters with the keys at repull.dev → API Keys.</span></>
          : <span style={{ color: "#a32020" }}>No Repull key is set.</span>}
      </p>
      {r.capError && <p className="callout small">Repull refused to switch on more listings: <i>{r.capError}</i> Upgrade or raise the spending cap at repull.dev → Dashboard → Billing.</p>}
      <div className="kpis">
        <Kpi v={r.on} label="Listings switched on" sub="across all hosts, including yours" />
        <Kpi v={r.paid} label="Listings hosts pay for" />
        <Kpi v={r.paused} label="Paused" sub="connected but over a host's plan" />
        <Kpi v={gbp(r.costGbp)} label="Repull cost (estimate)" sub={`a month on Starter: about ${gbp(99 * r.fxRate)} incl. 10, then ${gbp(5 * r.fxRate, 2)} each (Repull bills in dollars, converted at ${r.fxLive ? "today's" : "an approximate"} rate)`} />
      </div>
      {open && <div className="table-wrap"><table className="table">
        <thead><tr><th>Host</th><th>Switched on</th><th>Pays for</th><th>Paused</th><th>Checked</th></tr></thead>
        <tbody>{r.hosts.map((h) => <tr key={h.id}>
          <td><b>{h.name}</b>{h.is_owner && <span className="muted small"> · you</span>}{h.repull_cap_error && <div className="small" style={{ color: "#a86a00" }}>Repull refused: {h.repull_cap_error}</div>}</td>
          <td>{h.repull_on ?? "–"}</td><td>{h.is_owner ? "No limit" : h.repull_slots ?? "–"}</td><td>{h.repull_paused || "–"}</td>
          <td className="muted small">{h.repull_slots_at ? day(h.repull_slots_at) : "–"}</td></tr>)}</tbody>
      </table></div>}
    </section>
  );
}

function Kpi({ v, label, sub }: { v: number | string; label: string; sub?: string }) {
  return <div className="kpi"><b>{v}</b><span>{label}</span>{sub && <small className="muted">{sub}</small>}</div>;
}

function ToolCard({ name, hosts, of, rows, soon }: { name: string; hosts: number; of: number; rows: [string, number][]; soon?: boolean }) {
  return (
    <section className="panel own-tool">
      <div className="row" style={{ justifyContent: "space-between" }}><h3>{name}</h3>{soon && <span className="pill sev-routine">Coming soon</span>}</div>
      <p className="muted small">{soon ? `${hosts} of ${of} hosts want it` : `Used by ${hosts} of ${of} host${of === 1 ? "" : "s"}`}</p>
      {!soon && <div className="own-meter"><span style={{ width: `${of ? (hosts / of) * 100 : 0}%` }} /></div>}
      <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v.toLocaleString("en-GB")}</dd></div>)}</dl>
    </section>
  );
}

/** Single-series column chart: thin columns from one baseline, hover or tap a column for its value. */
function ColumnChart({ data, fmt, name }: { data: { label: string; value: number }[]; fmt: (n: number) => string; name: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 520, H = 190, top = 24, bottom = 26, max = Math.max(1, ...data.map((d) => d.value));
  const slot = W / data.length, bw = Math.min(24, slot * 0.5);
  const y = (v: number) => top + (H - top - bottom) * (1 - v / max);
  const shown = hover ?? data.length - 1;
  return (
    <figure className="own-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${name}: ${data.map((d) => `${d.label} ${fmt(d.value)}`).join(", ")}`} onMouseLeave={() => setHover(null)}>
        <line x1="0" x2={W} y1={H - bottom} y2={H - bottom} className="own-base" />
        {data.map((d, i) => {
          const x = slot * i + slot / 2, yy = y(d.value), h = H - bottom - yy;
          return (
            <g key={d.label} onMouseEnter={() => setHover(i)} onClick={() => setHover(i)}>
              <rect x={slot * i} y={0} width={slot} height={H} fill="transparent" />
              {h > 0 && <path d={`M${x - bw / 2},${H - bottom} V${yy + Math.min(4, h)} q0,-4 4,-4 h${bw - 8} q4,0 4,4 V${H - bottom} z`} className={`own-bar${i === shown ? " on" : ""}`} />}
              {i === shown && <text x={x} y={Math.max(14, yy - 8)} textAnchor="middle" className="own-val">{fmt(d.value)}</text>}
              <text x={x} y={H - 8} textAnchor="middle" className="own-lab">{d.label}</text>
            </g>
          );
        })}
      </svg>
      <details className="small"><summary>Show as table</summary>
        <table className="table"><tbody>{data.map((d) => <tr key={d.label}><td>{d.label}</td><td>{fmt(d.value)}</td></tr>)}</tbody></table></details>
    </figure>
  );
}

type Filter = "all" | "free" | "paying" | "trial" | "ended" | "nocard";
function Customers({ hosts, reload }: { hosts: Host[]; reload: () => void }) {
  const [busy, setBusy] = useState("");
  const act = async (h: Host, action: "charge" | "free") => {
    const text = action === "charge"
      ? `Start charging ${h.name}?\n\nNext time they open TrustiHost they'll be asked to choose a package and add a card. They pay per listing straight away. Until they pay, their portal is paused.`
      : `Let ${h.name} use TrustiHost free? They won't be asked for a card.`;
    if (!(await confirmBox(text))) return;
    setBusy(h.id);
    try { await api(`/api/owner/accounts/${h.id}`, { body: { action } }); reload(); } catch (e) { void alertBox((e as Error).message); } finally { setBusy(""); }
  };
  const reset = async (h: Host) => {
    if (!(await confirmBox(`Send ${h.name} a link to choose a new password?\n\nIt goes to ${h.admin_email ?? "their admin email"} and works once, for 24 hours. Their old password keeps working until they use it.`))) return;
    setBusy(h.id);
    try {
      const r = await api<{ email: string; link: string; emailed: boolean }>(`/api/owner/accounts/${h.id}`, { body: { action: "reset" } });
      try { await navigator.clipboard.writeText(r.link); } catch { /* not allowed here */ }
      void alertBox(`${r.emailed ? `Emailed to ${r.email}.` : `Email isn't available, so send it yourself.`} The link is also copied, so you can paste it into WhatsApp or a text:\n\n${r.link}\n\nThey sign in with ${r.email} and their new password.`);
    } catch (e) { void alertBox((e as Error).message); } finally { setBusy(""); }
  };
  const [f, setF] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const match = (h: Host) => f === "all" || (f === "free" && h.plan_status === "free") || (f === "paying" && isPaying(h)) || (f === "trial" && h.plan_status === "trialing")
    || (f === "ended" && ["canceled", "unpaid", "incomplete_expired"].includes(h.plan_status)) || (f === "nocard" && h.plan_status === "incomplete");
  const rows = hosts.filter(match).filter((h) => !q || `${h.name} ${h.admin_name} ${h.admin_email}`.toLowerCase().includes(q.toLowerCase()));
  const counts: Record<Filter, number> = { all: hosts.length, free: hosts.filter((h) => h.plan_status === "free").length, paying: hosts.filter(isPaying).length, trial: hosts.filter((h) => h.plan_status === "trialing").length,
    ended: hosts.filter((h) => ["canceled", "unpaid", "incomplete_expired"].includes(h.plan_status)).length, nocard: hosts.filter((h) => h.plan_status === "incomplete").length };
  const csv = () => {
    const head = ["Business", "Contact", "Email", "Phone", "Status", "Package", "Billing", "Listings", "Billed listings", "Monthly revenue (GBP)", "Reports 30d", "AI solved 30d", "Cleans done 30d", "Calendars", "Bookings 30d", "Team", "Last active", "Signed up"];
    const lines = rows.map((h) => [h.name, h.admin_name ?? "", h.admin_email ?? "", h.admin_phone ?? "", STATUS[h.plan_status]?.[0] ?? h.plan_status, planName(h.plan_tier), h.billing_interval === "year" ? "Yearly" : "Monthly",
      h.listings, h.billed, (h.monthly / 100).toFixed(2), h.usage.reports30, h.usage.aiSolved30, h.usage.cleansDone30, h.usage.calendars, h.usage.bookings30, h.team, h.usage.lastActivity ? day(h.usage.lastActivity) : "Never", day(h.created_at)]);
    const text = [head, ...lines].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" })); a.download = "trustihost-customers.csv"; a.click();
  };
  if (!hosts.length) return <div className="empty">No hosts have signed up yet. Share your website to get the first ones.</div>;
  return (<>
    <div className="row" style={{ gap: 10, justifyContent: "space-between" }}>
      <div className="seg" role="group" aria-label="Show">
        {([["all", "All"], ["free", "Free"], ["paying", "Paying"], ["trial", "Trial"], ["nocard", "No card"], ["ended", "Ended"]] as [Filter, string][]).map(([k, l]) =>
          <button key={k} aria-pressed={f === k} onClick={() => setF(k)}>{l} {counts[k]}</button>)}
      </div>
      <div className="row" style={{ gap: 8 }}>
        <input type="text" placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} aria-label="Search customers" />
        <button className="btn small" onClick={csv}>Download CSV</button>
      </div>
    </div>
    <div className="panel scroll-x" style={{ padding: 0 }}>
      <table className="table own-table">
        <thead><tr><th>Customer</th><th>Status</th><th>Package</th><th>Listings</th><th>Revenue</th><th>Maintenance</th><th>Cleaning</th><th>Channels</th><th>Last active</th></tr></thead>
        <tbody>{rows.map((h) => {
          const [label, cls] = STATUS[h.plan_status] ?? [h.plan_status, "sev-routine"];
          return (
            <tr key={h.id}>
              <td><b>{h.name}</b><div className="muted small">{h.admin_name}{h.admin_email ? <> · <a href={`mailto:${h.admin_email}`}>{h.admin_email}</a></> : null}</div>
                {h.admin_phone && <div className="muted small"><a href={`tel:${h.admin_phone}`}>{h.admin_phone}</a></div>}
                <div className="muted small">Since {day(h.created_at)} · team of {h.team}</div>
                {h.admin_email && <button className="linkish small" disabled={busy === h.id} onClick={() => reset(h)}>{busy === h.id ? "…" : "Reset password"}</button>}</td>
              <td><span className={`pill ${cls}`}>{label}</span>
                {h.plan_status === "free" && <button className="btn small" style={{ marginTop: 6, whiteSpace: "nowrap" }} disabled={busy === h.id} onClick={() => act(h, "charge")}>{busy === h.id ? "…" : "Ask for card"}</button>}
                {["incomplete", "incomplete_expired", "canceled"].includes(h.plan_status) && <button className="linkish small" style={{ marginTop: 6, display: "block" }} disabled={busy === h.id} onClick={() => act(h, "free")}>Make free</button>}
                <div className="muted small">{h.plan_status === "trialing" ? `Trial ends ${day(h.trial_ends_at)}` : h.cancel_at ? `Ends ${day(h.cancel_at)}` : isPaying(h) && h.period_ends_at ? `Renews ${day(h.period_ends_at)}` : ""}</div></td>
              <td>{planName(h.plan_tier)}<div className="muted small">{h.billing_interval === "year" ? "Yearly" : "Monthly"} · {money(h.perListing)}/listing/mo</div></td>
              <td><b>{h.listings}</b>{h.all_properties > h.listings && <div className="muted small">+{h.all_properties - h.listings} hidden</div>}</td>
              <td><b>{isPaying(h) ? money(h.monthly) : "–"}</b><div className="muted small">{isPaying(h) ? "a month" : h.plan_status === "trialing" ? `${money(h.monthly)} after trial` : ""}</div></td>
              <td>{h.usage.reports30} reports<div className="muted small">{h.usage.aiSolved30} solved by AI · {h.usage.fixed30} fixed</div></td>
              <td>{h.usage.cleansDone30} cleans<div className="muted small">{h.usage.cleansUpcoming} coming up · {h.cleaners} cleaner{h.cleaners === 1 ? "" : "s"}</div></td>
              <td>{h.usage.calendars} calendar{h.usage.calendars === 1 ? "" : "s"}<div className="muted small">{h.usage.bookings30} new bookings · {h.usage.upcomingBookings} upcoming</div></td>
              <td>{ago(h.usage.lastActivity)}</td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
    <p className="muted small">Usage is for the last 30 days. &quot;Last active&quot; is the latest sign-in, guest report or clean.</p>
  </>);
}

function Demos({ m }: { m: Metrics }) {
  const now = Date.now();
  const cal = m.calendly;
  const upcoming = cal.demos.filter((d) => new Date(d.start).getTime() > now).sort((a, b) => +new Date(a.start) - +new Date(b.start));
  const past = cal.demos.filter((d) => new Date(d.start).getTime() <= now);
  const row = (d: CalDemo) => (
    <tr key={d.start + d.email}><td><b>{when(d.start)}</b>{d.status !== "active" && <div><span className="pill sev-routine">Cancelled</span></div>}</td>
      <td>{d.name}<div className="muted small">{d.email && <a href={`mailto:${d.email}`}>{d.email}</a>}</div></td>
      <td className="small">{d.answers.length ? d.answers.map((a) => <div key={a.q}><span className="muted">{a.q}:</span> {a.a}</div>) : "–"}</td>
      <td>{d.joinUrl && d.status === "active" && new Date(d.end).getTime() > now ? <a className="btn small" href={d.joinUrl} target="_blank" rel="noopener">Join call</a> : null}</td></tr>
  );
  return (<>
    <section className="panel">
      <h3>Demos booked in Calendly</h3>
      {!cal.connected ? (
        <div className="muted small">
          <p>To list your Calendly bookings here, connect Calendly once:</p>
          <ol>
            <li>In Calendly, go to <b>Integrations &amp; apps → API and webhooks</b> and click <b>Generate new token</b>. Name it &quot;TrustiHost&quot; and copy it.</li>
            <li>In Vercel, open your project → <b>Settings → Environment Variables</b>, add <span className="mono">CALENDLY_API_TOKEN</span> with the token as the value (tick <b>Sensitive</b>), and save.</li>
            <li>Go to <b>Deployments</b> → ⋯ on the latest one → <b>Redeploy</b>.</li>
          </ol>
          <p>Until then, Calendly emails you about each booking and adds it to your Outlook calendar.</p>
        </div>
      ) : cal.error ? <p className="callout">{cal.error}</p> : (<>
        <h4 className="own-h4">Coming up · {upcoming.length}</h4>
        {upcoming.length ? <div className="scroll-x"><table className="table"><thead><tr><th>When</th><th>Who</th><th>Their answers</th><th /></tr></thead><tbody>{upcoming.map(row)}</tbody></table></div>
          : <p className="muted small">No demos booked yet.</p>}
        {past.length > 0 && <><h4 className="own-h4">Last 30 days · {past.length}</h4>
          <div className="scroll-x"><table className="table"><thead><tr><th>When</th><th>Who</th><th>Their answers</th><th /></tr></thead><tbody>{past.map(row)}</tbody></table></div></>}
      </>)}
    </section>
    <section className="panel">
      <h3>Call-back requests · {m.demos.length}</h3>
      {m.demos.length === 0 ? <p className="muted small">Nobody yet. People who choose &quot;Ask us to call you&quot; on the website appear here, and your admins with alerts on get a text.</p> : (
        <div className="scroll-x"><table className="table"><thead><tr><th>Name</th><th>Contact</th><th>Business</th><th>Listings</th><th>Best time</th><th>Message</th><th>Asked</th></tr></thead>
          <tbody>{m.demos.map((d) => <tr key={d.id}><td>{d.name}</td><td><a href={`mailto:${d.email}`}>{d.email}</a>{d.phone && <><br /><a href={`tel:${d.phone}`}>{d.phone}</a></>}</td><td>{d.company || "–"}</td><td>{d.listings ?? "–"}</td><td>{d.best_time || "–"}</td><td style={{ maxWidth: 260 }}>{d.message || "–"}</td><td>{day(d.created_at)}</td></tr>)}</tbody></table></div>
      )}
    </section>
    <DemoBooking />
  </>);
}

type ErrRow = { id: string; account_name: string | null; person: string | null; page: string; message: string; status: number | null; source: string; count: number; first_at: string; last_at: string; resolved_at: string | null };
/** Every error hosts (and you) have seen on screen, page crashes and failed background jobs, newest first. */
function Errors({ onCount }: { onCount: (n: number) => void }) {
  const [rows, setRows] = useState<ErrRow[] | null>(null);
  const [all, setAll] = useState(false), [q, setQ] = useState(""), [busy, setBusy] = useState(false), [e, setE] = useState("");
  const load = useCallback(() => api<{ errors: ErrRow[] }>(`/api/owner/errors${all ? "?all=1" : ""}`).then((r) => { setRows(r.errors); if (!all) onCount(r.errors.length); }).catch((x) => setE(x.message)), [all, onCount]);
  useEffect(() => { load(); }, [load]);
  const done = async (ids: string[] | "all") => {
    setBusy(true);
    try { const r = await api<{ errors: ErrRow[] }>("/api/owner/errors", { body: ids === "all" ? { all: true } : { ids } }); setRows(r.errors); onCount(r.errors.length); }
    catch (x) { setE((x as Error).message); } finally { setBusy(false); }
  };
  const when = (d: string) => new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const shown = (rows ?? []).filter((r) => !q.trim() || `${r.account_name} ${r.person} ${r.page} ${r.message}`.toLowerCase().includes(q.trim().toLowerCase()));
  const src: Record<string, string> = { screen: "Seen on screen", browser: "Page crashed", server: "Server" };
  return (
    <section className="panel er">
      <div className="er-head">
        <div className="grow"><h2>Errors</h2><p className="muted small">Every error message you or a host has seen, page crashes, and background jobs that failed (last 30 days). The same error on the same page is counted, not repeated.</p></div>
        <button className="btn small" onClick={load}>Refresh</button>
        {!all && !!rows?.length && <button className="btn small" disabled={busy} onClick={() => done("all")}>Mark all dealt with</button>}
      </div>
      <div className="er-tools">
        <input type="search" placeholder="Search errors, hosts or pages" value={q} onChange={(x) => setQ(x.target.value)} />
        <label className="er-all"><input type="checkbox" checked={all} onChange={(x) => setAll(x.target.checked)} /> Show dealt with</label>
      </div>
      {e && <p className="callout small">{e}</p>}
      {!rows ? <p className="muted">Loading…</p> : !shown.length ? <p className="callout ok">✓ No errors to look at.</p> :
        <ul className="er-list">{shown.map((r) => (
          <li key={r.id} className={r.resolved_at ? "done" : ""}>
            <div className="er-top">
              <b>{r.account_name ?? "Unknown account"}{r.person ? ` · ${r.person}` : ""}</b>
              <span className={`er-src ${r.source}`}>{src[r.source] ?? r.source}</span>
              {r.count > 1 && <span className="er-n">×{r.count}</span>}
              <small className="muted">{when(r.last_at)}</small>
            </div>
            <p className="er-msg">{r.message}</p>
            <div className="er-foot"><small className="muted">{r.page || "—"}{r.status ? ` · status ${r.status}` : ""}{r.count > 1 ? ` · first ${when(r.first_at)}` : ""}</small>
              {!r.resolved_at && <button className="btn small" disabled={busy} onClick={() => done([r.id])}>Dealt with</button>}</div>
          </li>))}</ul>}
    </section>
  );
}

function Waitlist({ rows }: { rows: Metrics["waitlist"] }) {
  return (
    <section className="panel">
      <h3>Starter waitlist · {rows.length}</h3>
      <p className="muted small">{rows.reduce((t, w) => t + (w.listings ?? 0), 0)} listings between them. Email them when Starter opens.</p>
      {rows.length === 0 ? <p className="muted small">Nobody yet. People who tap &quot;Join the waitlist&quot; on the Starter package appear here.</p> : (
        <div className="scroll-x"><table className="table"><thead><tr><th>Name</th><th>Email</th><th>Business</th><th>Listings</th><th>Joined</th></tr></thead>
          <tbody>{rows.map((w) => <tr key={w.email + w.plan}><td>{w.name}</td><td><a href={`mailto:${w.email}`}>{w.email}</a></td><td>{w.company || "–"}</td><td>{w.listings ?? "–"}</td><td>{day(w.created_at)}</td></tr>)}</tbody></table></div>
      )}
    </section>
  );
}

/** Where the TrustiHost owner pastes their Calendly link, so visitors can book demos in their free slots. */
/** Every new host adds a card at sign-up; existing free hosts can be asked for one too. */
type Diagnosis = { connected: boolean; mode: "live" | "test" | null; vars: { name: string; holds: string }[]; problems: string[] };

/** Shows what the live site can see of the Stripe keys: names and key types only, never values. */
function StripeCheck({ d }: { d: Diagnosis }) {
  return (
    <div className={d.connected ? "callout ok" : "callout"} style={{ display: "grid", gap: 8 }}>
      <b>{d.connected ? `Stripe connected (${d.mode} mode)` : "Stripe isn't connected yet"}</b>
      {d.vars.length > 0
        ? <div className="small">The site can see: {d.vars.map((v, i) => <span key={v.name}>{i ? ", " : ""}<code>{v.name}</code> ({v.holds})</span>)}</div>
        : <div className="small">The site can&apos;t see any Stripe variables.</div>}
      {d.problems.length > 0 && <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{d.problems.map(p => <li key={p}>{p}</li>)}</ul>}
    </div>
  );
}

function Charging({ hosts, reload }: { hosts: Host[]; reload: () => void }) {
  const [c, setC] = useState<{ on: boolean; stripe: boolean; payForm: boolean; diagnosis?: Diagnosis } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => { api<{ on: boolean; stripe: boolean; payForm: boolean }>("/api/owner/charging").then(setC).catch((e) => setErr(e.message)); }, []);
  const free = hosts.filter((h) => h.plan_status === "free").length;
  async function askAll() {
    if (!(await confirmBox(`Ask all ${free} free host${free === 1 ? "" : "s"} for a card?\n\nNext time they open TrustiHost they'll choose a package and add a card. They pay per listing straight away. Until they pay, their portal is paused.`))) return;
    setBusy(true); setErr("");
    try { const r = await api<{ moved: number }>("/api/owner/charging", { body: { action: "require-all" } }); setMsg(`${r.moved} host${r.moved === 1 ? "" : "s"} will be asked for a card.`); reload(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <section className="panel">
      <div className="row" style={{ justifyContent: "space-between", gap: 10 }}>
        <div><h3 style={{ margin: 0 }}>Payment at sign-up</h3>
          <p className="muted small" style={{ margin: "4px 0 0" }}>{!c ? "Loading…" : c.on
            ? "On. Every new host pays by card straight after the sign-up form, per listing."
            : "Waiting for Stripe. Until the Stripe keys are added, new hosts can sign up without a card."}</p></div>
        {c && <span className={`pill ${c.on ? "s-fixed" : "s-escalated"}`}>{c.on ? "Card required" : "Not live yet"}</span>}
      </div>
      {c?.diagnosis && <StripeCheck d={c.diagnosis} />}
      {free > 0 && <div className="row" style={{ gap: 10 }}>
        <span className="muted small grow">{free} host{free === 1 ? " is" : "s are"} on a free account with no card.</span>
        <button className="btn primary small" disabled={busy || !c?.stripe} onClick={askAll}>{busy ? "Updating…" : `Ask all ${free} for a card`}</button>
      </div>}
      {msg && <p className="callout ok">{msg}</p>}
      {err && <p className="callout">{err}</p>}
    </section>
  );
}

type Review = { account_id: string; account: string; kind: "home" | "building"; key: string; name: string; listings: string[]; flag: string | null; decision: "auto" | "approved" | "rejected"; flagged_at: string | null; checked_at: string;
  backbilled_pence: number; backbilled_at: string | null;
  backbill: { owedPence: number; from: string; to: string; months: number; monthlyPence: number; billable: boolean; why: string | null } | null };

/** Duplicate listings and rooms get a cheaper price; this is where TrustiHost checks nobody is passing off separate homes as one. */
function ListingReviews({ reload }: { reload: () => void }) {
  const [rows, setRows] = useState<Review[] | null>(null);
  const [show, setShow] = useState<"problems" | "all">("problems");
  const [busy, setBusy] = useState(""); const [err, setErr] = useState("");
  useEffect(() => { api<{ reviews: Review[] }>("/api/owner/listing-reviews").then((r) => setRows(r.reviews)).catch((e) => setErr((e as Error).message)); }, []);
  async function backbill(r: Review) {
    const b = r.backbill!; const short = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    const typed = (await promptBox(`Add a back-bill to ${r.account}'s next bill?\n\n${r.name}: ${r.listings.length} listings on the cheaper price from ${short(b.from)} to ${short(b.to)} (${b.months} months × ${money(b.monthlyPence)}).\n\nAmount in £ (up to ${money(b.owedPence)}):`, (b.owedPence / 100).toFixed(2), { ok: "Add back-bill" }));
    if (typed === null) return;
    const pence = Math.round(Number(typed.replace(/[£,\s]/g, "")) * 100);
    if (!Number.isFinite(pence)) { setErr("Enter an amount like 45.00."); return; }
    await act(r, { action: "backbill", amountPence: pence });
  }
  async function act(r: Review, body: Record<string, unknown>) {
    setBusy(`${r.account_id}${r.kind}${r.key}`); setErr("");
    try { const x = await api<{ reviews: Review[] }>("/api/owner/listing-reviews", { body: { accountId: r.account_id, kind: r.kind, key: r.key, ...body } }); setRows(x.reviews); reload(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  if (!rows) return <section className="panel"><h3>Duplicate listings &amp; rooms</h3><p className="muted small">{err || "Loading…"}</p></section>;
  const problems = rows.filter((r) => r.flag && r.decision === "auto");
  const list = show === "problems" ? rows.filter((r) => r.flag || r.decision !== "auto") : rows;
  return (
    <section className="panel">
      <div className="row" style={{ justifyContent: "space-between", gap: 10 }}>
        <div><h3 style={{ margin: 0 }}>Duplicate listings &amp; rooms</h3>
          <p className="muted small" style={{ margin: "4px 0 0" }}>Duplicates are £5 each instead of the package price; rooms cost the same as a property on Starter and Pro and £35 on Complete (hosts who signed up before 15 Dec 2026 keep their old room price). Checked every few hours: guests staying at two &quot;duplicates&quot; on the same nights, different postcodes, map positions more than 150 m apart, different bedroom counts, a &quot;room&quot; listed as an entire home, or no address at all bills them as separate homes until you decide. When that happens, <b>Back-bill</b> adds the price difference for the time they were on the cheaper price to the host&apos;s next bill.</p></div>
        <div className="seg" role="group" aria-label="Show">
          <button type="button" aria-pressed={show === "problems"} onClick={() => setShow("problems")}>Needs a look{problems.length ? ` (${problems.length})` : ""}</button>
          <button type="button" aria-pressed={show === "all"} onClick={() => setShow("all")}>All ({rows.length})</button>
        </div>
      </div>
      {err && <p className="callout">{err}</p>}
      {list.length === 0 ? <p className="muted small">{rows.length ? "Nothing to look at: every duplicate home and room building passes the checks." : "No host has grouped duplicate listings or rooms yet."}</p> :
      <div className="scroll-x"><table className="table own-table">
        <thead><tr><th>Host</th><th>Home</th><th>Listings</th><th>Check</th><th>Billed as</th><th>Owed</th><th /></tr></thead>
        <tbody>{list.map((r) => {
          const id = `${r.account_id}${r.kind}${r.key}`;
          const separate = r.decision === "rejected" || (r.decision === "auto" && !!r.flag);
          return (
            <tr key={id}>
              <td>{r.account}</td>
              <td><b>{r.name}</b><br /><span className="muted small">{r.kind === "home" ? "Duplicate listings" : "Rooms in a building"}</span></td>
              <td className="small">{r.listings.join(", ") || "–"}</td>
              <td className="small">{r.flag ? <span style={{ color: "#a15c00" }}>{r.flag}</span> : <span className="muted">Passes</span>}</td>
              <td><span className={`pill ${separate ? "s-escalated" : "s-fixed"}`}>{separate ? "Separate homes" : r.kind === "home" ? "Duplicates" : "Rooms"}</span>
                {r.decision !== "auto" && <><br /><span className="muted small">{r.decision === "approved" ? "Approved by you" : "Rejected by you"}</span></>}</td>
              <td className="small">{r.backbill && r.backbill.owedPence >= 100 ? <><b>{money(r.backbill.owedPence)}</b><br /><span className="muted">{r.backbill.months} months on the cheaper price</span>{r.backbill.why && <><br /><span className="muted">{r.backbill.why}</span></>}</> : <span className="muted">–</span>}
                {r.backbilled_pence > 0 && <><br /><span className="muted">{money(r.backbilled_pence)} already back-billed</span></>}</td>
              <td><div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {r.decision !== "approved" && <button className="btn small" disabled={busy === id} onClick={() => act(r, { decision: "approved" })}>Approve</button>}
                {r.decision !== "rejected" && <button className="btn small" disabled={busy === id} onClick={() => act(r, { decision: "rejected" })}>Bill separately</button>}
                {r.decision !== "auto" && <button className="btn small" disabled={busy === id} onClick={() => act(r, { decision: "auto" })}>Back to automatic</button>}
                {r.backbill?.billable && <button className="btn small" disabled={busy === id} onClick={() => backbill(r)}>Back-bill {money(r.backbill.owedPence)}</button>}
                <button className="linkish small" disabled={busy === id} onClick={() => act(r, { action: "recheck" })}>Check now</button>
              </div></td>
            </tr>);
        })}</tbody>
      </table></div>}
    </section>
  );
}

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
