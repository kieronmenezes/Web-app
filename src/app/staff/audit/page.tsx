"use client";
import { useCallback, useEffect, useState } from "react";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";

type Step = { check: number; name: string; pass: boolean; detail: string; evidence: string[] };
type Run = { id?: string; ran_at: string; finished_at: string; by: string; passed: number; total: number; steps: Step[] };
const when = (s: string) => new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });

export default function AuditPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="wide au">{me.is_admin ? <Audit /> : <p className="callout">Only admins can run these checks.</p>}</div></main>}</StaffGate>;
}

function Audit() {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const [open, setOpen] = useState<Run | null>(null);
  const load = useCallback(() => api<{ runs: Run[] }>("/api/staff/audit/properties").then((r) => { setRuns(r.runs); setOpen((o) => o ?? r.runs[0] ?? null); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  async function run() {
    setBusy(true); setErr("");
    try { const r = await api<Run>("/api/staff/audit/properties", { method: "POST" }); setOpen(r); await load(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="col" style={{ gap: 14 }}>
      <header className="au-head no-print">
        <div className="grow"><h1>Listing controls check</h1>
          <p className="muted">Proves, against the live system, that listings are created, saved, edited and protected correctly. It uses throwaway listings in your account and deletes them afterwards. Every run is kept as evidence.</p></div>
        <button className="btn primary" disabled={busy} onClick={run}>{busy ? "Running checks…" : "Run the checks now"}</button>
      </header>
      {err && <p className="callout">{err}</p>}
      {open && <Report r={open} />}
      {runs && runs.length > 1 && <section className="au-hist no-print"><h2>Earlier runs</h2>
        {runs.map((r) => <button key={r.id ?? r.ran_at} className={open?.ran_at === r.ran_at ? "on" : ""} onClick={() => setOpen(r)}>
          <b className={r.passed === r.total ? "ok" : "bad"}>{r.passed}/{r.total}</b> {when(r.ran_at)} · {r.by}</button>)}
      </section>}
    </div>
  );
}

function Report({ r }: { r: Run }) {
  const all = r.passed === r.total;
  return (
    <section className="au-report">
      <div className={`au-sum ${all ? "ok" : "bad"}`}>
        <b>{all ? "All checks passed" : `${r.total - r.passed} check${r.total - r.passed === 1 ? "" : "s"} failed`}</b>
        <span>{r.passed} of {r.total} · run {when(r.ran_at)} by {r.by} · finished {when(r.finished_at)}</span>
        <button className="btn small no-print" onClick={() => window.print()}>Print or save as PDF</button>
      </div>
      <ol className="au-steps">
        {r.steps.map((s) => (
          <li key={s.check} className={s.pass ? "ok" : "bad"}>
            <div className="au-step-h"><span className="au-badge">{s.pass ? "PASS" : "FAIL"}</span><b>{s.check}. {s.name}</b></div>
            <p>{s.detail}</p>
            <ul>{s.evidence.map((e, i) => <li key={i}><code>{e}</code></li>)}</ul>
          </li>
        ))}
      </ol>
    </section>
  );
}
