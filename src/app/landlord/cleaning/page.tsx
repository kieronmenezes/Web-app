"use client";
import { useState } from "react";
import { LandlordNav, Top, useLandlord } from "../shared";

type Clean = { id: string; property: string; date: string; next_guests: string | null; status: string; cleaner: string | null; started_at: string | null; finished_at: string | null;
  note: string | null; tasks: number; done: number; damage: number; photos: { url: string; damage: boolean }[]; low: { name: string; count: number; par: number; unit: string }[] };

const day = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const time = (t: string) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const STATUS: Record<string, [string, string]> = { scheduled: ["Booked", "grey"], in_progress: ["Cleaning now", "amber"], done: ["Guest ready", "green"] };

export default function LandlordCleaning() {
  const { me, d, err } = useLandlord<{ cleans: Clean[] }>("/api/landlord/cleaning");
  const [tab, setTab] = useState<"upcoming" | "done">("done");
  const [open, setOpen] = useState<string | null>(null);
  if (!me) return <main className="ll-page">{err ? <p className="callout">{err}</p> : <p className="muted">Loading…</p>}</main>;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const list = (d?.cleans ?? []).filter((c) => (tab === "upcoming" ? c.status !== "done" && c.date >= today : c.status === "done" || c.date < today));
  const shown = tab === "upcoming" ? [...list].reverse() : list;
  return (
    <main className="ll-page">
      <Top me={me} />
      <LandlordNav me={me} at="/landlord/cleaning" />
      <div><h1 style={{ margin: 0 }}>Cleaning</h1><p className="muted small">Every clean at your home{d && new Set(d.cleans.map((c) => c.property)).size > 1 ? "s" : ""} from the last two months and the next month, with the cleaner&apos;s photos.</p></div>
      {err && <p className="callout">{err}</p>}
      <section className="ios-card">
        <div className="cl-topline"><h3>{tab === "done" ? "Recent cleans" : "Coming up"}</h3>
          <div className="ios-seg" role="group" aria-label="Show"><button aria-pressed={tab === "done"} onClick={() => setTab("done")}>Recent</button><button aria-pressed={tab === "upcoming"} onClick={() => setTab("upcoming")}>Coming up</button></div></div>
        {!d ? <p className="muted small">Loading…</p> : shown.length === 0 ? <p className="muted small">{tab === "done" ? "No cleans in the last two months." : "No cleans booked yet."}</p> :
          <div className="ios-group">{shown.map((c) => {
            const [label, tone] = STATUS[c.status] ?? (c.date < today ? ["Not marked done", "amber"] : ["Booked", "grey"]);
            const isOpen = open === c.id;
            return (
              <div key={c.id} className="ll-row">
                <button type="button" className="ll-row-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : c.id)}>
                  <span className="grow"><b>{day(c.date)}</b><span className="muted small">{c.property}{c.cleaner ? ` · ${c.cleaner}` : ""}{c.status === "done" && c.finished_at ? ` · finished ${time(c.finished_at)}` : ""}</span></span>
                  {c.damage > 0 && <em className="pp-pill red">Damage reported</em>}
                  {c.low.length > 0 && <em className="pp-pill amber">Supplies low</em>}
                  <em className={`pp-pill ${tone}`}>{label}</em>
                </button>
                {isOpen && <div className="ll-row-body">
                  <p className="small">{c.tasks ? `Checklist: ${c.done} of ${c.tasks} done.` : "No checklist for this clean."}{c.next_guests ? ` Next guests arrive ${day(c.next_guests)}.` : ""}</p>
                  {c.note && <p className="small"><b>Cleaner&apos;s note:</b> {c.note}</p>}
                  {c.low.length > 0 && <p className="small"><b>Running low:</b> {c.low.map((x) => `${x.name} (${x.count} of ${x.par}${x.unit ? ` ${x.unit}` : ""})`).join(", ")}</p>}
                  {c.photos.length > 0 ? <div className="ll-photos">{c.photos.map((p) => <a key={p.url} href={p.url} target="_blank" rel="noreferrer" className={p.damage ? "dmg" : ""}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={p.url} alt={p.damage ? "Damage photo" : "Photo after cleaning"} loading="lazy" />{p.damage && <span>Damage</span>}</a>)}</div>
                    : <p className="muted small">No photos{c.status === "done" ? "" : " yet"}.</p>}
                </div>}
              </div>
            );
          })}</div>}
      </section>
    </main>
  );
}
