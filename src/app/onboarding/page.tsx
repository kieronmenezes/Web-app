"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import StaffGate from "@/components/StaffGate";
import { api, ago } from "@/components/client";
import { Icon, Ring, fmtDate } from "./kit";
import { NewOnboarding, ShareSheet, type ShareTarget } from "./host";

type Row = {
  id: string; name: string; city: string; postcode: string; source: string; contact_name: string; contact_company: string; status: string; unseen: boolean;
  due_date: string | null; updated_at: string; landlord_at: string | null; property: string | null; total: number; provided: number; approved: number; review: number;
  progress: number; score: number; stage: string; issues: number;
};
type Alert = { id: string; name: string; item: string; title: string; state: string; expires: string | null; note?: string };
type Resp = { onboardings: Row[]; alerts: Alert[]; properties: { id: string; name: string }[] };

export default function OnboardingPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="wide ios ob-page">{me.is_admin ? <Board hostName={me.account_name} /> : <section className="ios-card"><h1>Property Onboarding</h1><p className="muted">Only admins can see onboarding, because it holds door codes and landlord documents. Ask an admin for access.</p></section>}</div></main>}</StaffGate>;
}

const STAGE_TONE: Record<string, string> = {
  "Ready to review": "amber", "Ready to go live": "st-fixed", Live: "st-fixed", Archived: "plain", "Not sent yet": "",
};
const SRC: Record<string, string> = { landlord: "Landlord", agent: "Agent", self: "Your own" };

function Board({ hostName }: { hostName: string }) {
  const router = useRouter();
  const [d, setD] = useState<Resp | null>(null);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<"active" | "live" | "archived">("active");
  const [creating, setCreating] = useState(false);
  const [share, setShare] = useState<{ o: ShareTarget; link: string } | null>(null);
  const [rules, setRules] = useState(false);
  const load = useCallback(() => api<Resp>("/api/onboarding").then((r) => { setD(r); setErr(""); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);

  if (err) return <p className="callout">{err}</p>;
  if (!d) return <p className="muted">Loading…</p>;
  const rows = d.onboardings;
  const active = rows.filter((r) => r.status !== "live" && r.status !== "archived");
  const shown = tab === "active" ? active : rows.filter((r) => r.status === (tab === "live" ? "live" : "archived"));
  const stat = (n: number, label: string, color: string, icon: string) => (
    <div className="ob-stat"><span className="ios-icon sm" style={{ background: color }}><Icon name={icon} size={17} /></span><b>{n}</b><span>{label}</span></div>
  );
  const expired = d.alerts.filter((a) => a.state === "expired" || a.state === "problem");

  return (
    <>
      <header className="ob-head mesh">
        <div className="grow">
          <h1>Property Onboarding</h1>
          <p className="muted">Take on homes from landlords, agents or yourself. One private link collects the certificates, codes, bills and inventory.</p>
        </div>
        <button className="ios-btn ob-new" onClick={() => setCreating(true)}><Icon name="plus" />Onboard a property</button>
      </header>

      <div className="ob-stats">
        {stat(active.filter((r) => /Waiting|Not sent|working/.test(r.stage)).length, "With the landlord or agent", "#6a3fd2", "clock")}
        {stat(active.filter((r) => r.stage === "Ready to review").length, "Ready to review", "#ff9f0a", "list")}
        {stat(active.filter((r) => r.stage === "Ready to go live").length, "Ready to go live", "#30a46c", "check")}
        {stat(rows.filter((r) => r.status === "live").length, "Live", "#6a3fd2", "home")}
      </div>

      <section className={`ob-watch${expired.length ? " bad" : d.alerts.length ? " warn" : ""}`}>
        <header>
          <span className="ios-icon sm" style={{ background: expired.length ? "#ff3b30" : d.alerts.length ? "#ff9f0a" : "#30a46c" }}><Icon name="shield" size={17} /></span>
          <div className="grow"><h2>Compliance watch</h2>
            <p className="muted small">{d.alerts.length ? `${d.alerts.length} thing${d.alerts.length > 1 ? "s" : ""} to sort across your listings` : "Every certificate we hold is in date. We'll flag anything 60 days before it runs out."}</p></div>
          <button className="ob-linkbtn" onClick={() => setRules(!rules)} aria-expanded={rules}>What&apos;s changing in the UK</button>
        </header>
        {rules && (
          <ul className="ob-rules-list">
            <li><b>Renters&apos; Rights Act.</b> The biggest change to renting in England in decades. If you rent homes from landlords to run as short lets, check how it affects your agreements.</li>
            <li><b>Short-let registration.</b> Scotland already licenses short lets, Wales is bringing in registration and licensing, and England is planning a national register. London keeps its 90-night limit.</li>
            <li><b>Energy ratings.</b> Homes rated F or G can&apos;t be let, and the government plans to raise the minimum EPC rating to C.</li>
            <li><b>Fire safety.</b> Short lets are treated like small businesses: a written fire risk assessment is required and should be reviewed regularly.</li>
            <li className="muted small">A guide only, not legal advice. Check your council&apos;s rules and GOV.UK for the latest dates.</li>
          </ul>
        )}
        {d.alerts.length > 0 && (
          <div className="ios-group">
            {d.alerts.slice(0, 8).map((a, i) => (
              <Link key={i} className="ios-cell ob-alert-row" href={`/onboarding/${a.id}?item=${a.item}`}>
                <span className={`ob-sev ${a.state}`} aria-hidden="true" />
                <span className="grow"><b>{a.title}</b><small className="muted">{a.name} · {a.note ?? (a.state === "soon" ? `Runs out ${fmtDate(a.expires)}` : "")}</small></span>
                <span className={`ios-pill ${a.state === "soon" ? "amber" : "red"}`}>{a.state === "expired" ? "Expired" : a.state === "soon" ? "Due soon" : "Needs action"}</span>
              </Link>
            ))}
          </div>
        )}
      </section>

      <div className="ob-tabs">
        <div className="ios-seg" role="group" aria-label="Show">
          {([["active", `In progress (${active.length})`], ["live", "Live"], ["archived", "Archived"]] as const).map(([k, l]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="ob-empty ios-card">
          <span className="ios-icon lg" style={{ background: "linear-gradient(125deg, #7a4dd8 0%, #5a35c8 40%, #3b178f 76%, #1f0c4a 100%)" }}><Icon name="home" size={30} /></span>
          <h2>{tab === "active" ? "No properties coming in yet" : tab === "live" ? "Nothing live yet" : "Nothing archived"}</h2>
          {tab === "active" && <><p className="muted">Start one and send the landlord a private link. They&apos;ll see a simple checklist: certificates, keys and codes, bills, meters, inventory and contacts.</p>
            <button className="ios-btn" onClick={() => setCreating(true)}><Icon name="plus" />Onboard a property</button></>}
        </div>
      ) : (
        <div className="ob-grid">
          {shown.map((r) => (
            <Link key={r.id} href={`/onboarding/${r.id}`} className="ob-tile">
              {r.unseen && <span className="ob-new-dot" aria-label="New activity" />}
              <div className="ob-tile-top">
                <Ring p={r.progress} size={52} color={r.stage === "Ready to go live" || r.status === "live" ? "#30a46c" : "#6a3fd2"} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <h3>{r.name}</h3>
                  <p className="muted small">{[r.city, r.postcode].filter(Boolean).join(" · ") || "No address yet"}</p>
                </div>
              </div>
              <div className="ob-tile-mid">
                <span className="ios-pill plain"><Icon name={r.source === "agent" ? "building" : r.source === "self" ? "home" : "user"} size={13} />{SRC[r.source]}{r.contact_name && r.source !== "self" ? `: ${r.contact_name}` : ""}</span>
              </div>
              <div className="ob-tile-foot">
                <span className={`ios-pill ${STAGE_TONE[r.stage] ?? "st-assigned"}`}>{r.stage}</span>
                {r.issues > 0 && <span className="ios-pill red">{r.issues} compliance issue{r.issues > 1 ? "s" : ""}</span>}
                {r.review > 0 && r.stage !== "Ready to review" && <span className="ios-pill amber">{r.review} to review</span>}
                <span className="grow" />
                <small className="muted">{r.due_date && r.status !== "live" ? `Due ${fmtDate(r.due_date)}` : `${r.provided}/${r.total} · ${ago(r.landlord_at ?? r.updated_at)}`}</small>
              </div>
            </Link>
          ))}
        </div>
      )}

      {creating && <NewOnboarding properties={d.properties} onClose={() => setCreating(false)} onCreated={(id, link, self) => {
        setCreating(false);
        if (self) { router.push(`/onboarding/${id}`); return; }
        load().then(() => api<{ onboarding: ShareTarget }>(`/api/onboarding/${id}`)).then((r) => r && setShare({ o: r.onboarding, link }));
      }} />}
      {share && <ShareSheet o={share.o} link={share.link} hostName={hostName} onChange={load} onClose={() => { const id = share.o.id; setShare(null); router.push(`/onboarding/${id}`); }} />}
    </>
  );
}
