"use client";
import { useState } from "react";
import { cash } from "@/components/StatementPaper";
import { LandlordNav, Top, useLandlord } from "../shared";

type Job = { id: string; ref: number; property: string; category: string; title: string; severity: string; status: string; technician: string | null; fix_note: string | null;
  cost: number | null; reported: string; closed: string | null; photos: { url: string; fix: boolean }[] };

const date = (t: string) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });
const STATUS: Record<string, [string, string]> = {
  troubleshooting: ["Being looked into", "amber"], escalated: ["Waiting for a technician", "amber"], assigned: ["Technician booked", "amber"],
  on_the_way: ["Technician on the way", "amber"], fixed: ["Fixed", "green"], resolved: ["Sorted", "green"],
};
const OPEN = ["troubleshooting", "escalated", "assigned", "on_the_way"];

export default function LandlordMaintenance() {
  const { me, d, err } = useLandlord<{ jobs: Job[] }>("/api/landlord/maintenance");
  const [open, setOpen] = useState<string | null>(null);
  if (!me) return <main className="ll-page">{err ? <p className="callout">{err}</p> : <p className="muted">Loading…</p>}</main>;
  const jobs = d?.jobs ?? [];
  const live = jobs.filter((j) => OPEN.includes(j.status)), past = jobs.filter((j) => !OPEN.includes(j.status));
  const c = me.currency;
  const spent = past.reduce((n, j) => n + (j.cost ?? 0), 0);
  const row = (j: Job) => {
    const [label, tone] = STATUS[j.status] ?? [j.status, "grey"];
    const isOpen = open === j.id;
    return (
      <div key={j.id} className="ll-row">
        <button type="button" className="ll-row-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : j.id)}>
          <span className="grow"><b>{j.title}</b><span className="muted small">{j.property} · {j.category} · reported {date(j.reported)}</span></span>
          {j.severity === "urgent" || j.severity === "emergency" ? <em className="pp-pill red">{j.severity === "emergency" ? "Emergency" : "Urgent"}</em> : null}
          {j.cost !== null && <span className="ll-cost">{cash(j.cost, c)}</span>}
          <em className={`pp-pill ${tone}`}>{label}</em>
        </button>
        {isOpen && <div className="ll-row-body">
          <p className="small">Job #{j.ref}{j.technician ? ` · Technician: ${j.technician}` : ""}{j.closed ? ` · Closed ${date(j.closed)}` : ""}</p>
          {j.fix_note && <p className="small"><b>What was done:</b> {j.fix_note}</p>}
          {j.cost !== null && <p className="small"><b>Cost:</b> {cash(j.cost, c)}</p>}
          {j.photos.length > 0 ? <div className="ll-photos">{j.photos.map((p) => <a key={p.url} href={p.url} target="_blank" rel="noreferrer">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={p.url} alt={p.fix ? "Photo after the repair" : "Photo of the problem"} loading="lazy" /><span>{p.fix ? "After" : "Reported"}</span></a>)}</div> : null}
        </div>}
      </div>
    );
  };
  return (
    <main className="ll-page">
      <Top me={me} />
      <LandlordNav me={me} at="/landlord/maintenance" />
      <div><h1 style={{ margin: 0 }}>Maintenance</h1><p className="muted small">Repairs at your homes: what&apos;s being worked on now, and what&apos;s been fixed in the last year.</p></div>
      {err && <p className="callout">{err}</p>}
      {d && <div className="cl-stats inv-stats">
        <div className="cl-stat"><b>{live.length}</b><span>Being worked on</span></div>
        <div className="cl-stat ready"><b>{past.length}</b><span>Fixed in the last year</span></div>
        <div className="cl-stat"><b>{cash(spent, c)}</b><span>Repair costs in the last year</span></div>
      </div>}
      <section className="ios-card"><h3>Being worked on</h3>
        {!d ? <p className="muted small">Loading…</p> : live.length === 0 ? <p className="muted small">Nothing at the moment.</p> : <div className="ios-group">{live.map(row)}</div>}</section>
      <section className="ios-card"><h3>Fixed</h3>
        {!d ? <p className="muted small">Loading…</p> : past.length === 0 ? <p className="muted small">No repairs in the last year.</p> : <div className="ios-group">{past.map(row)}</div>}</section>
    </main>
  );
}
