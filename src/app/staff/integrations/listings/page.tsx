"use client";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";
import { useNativeApp } from "@/components/app-mode";

type Row = { id: string; name: string; on: boolean; choice: "on" | "off" | null; upcoming: number; reason: string | null };
type Waiting = { id: string; name: string; active: boolean; reason: string | null };
type Data = { managed: boolean; slots: number | null; rows: Row[]; addPrice?: string | null; waiting?: Waiting[] };
/** One listing in the picker: in TrustiHost now (live or paused) or only on the booking sites. */
type Item = { id: string; name: string; inNow: boolean; status: string; upcoming: number; kind: "live" | "paused" | "new" };

export default function ListingsPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="col" style={{ gap: 16, maxWidth: 820, margin: "0 auto", width: "100%" }}>
    {me.is_admin ? <Suspense><Picker /></Suspense> : <p className="callout">Only admins can choose listings.</p>}
  </div></main>}</StaffGate>;
}

/**
 * Choose your listings: every listing on the host's Airbnb / Booking.com / Vrbo, ticked if it's in TrustiHost.
 * Tick to add, untick to remove, then Save. Arriving here after signing in to Airbnb, it first brings in new listings.
 */
function Picker() {
  const native = useNativeApp();
  const [d, setD] = useState<Data | null>(null);
  const [want, setWant] = useState<Record<string, boolean>>({});
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState("Loading your listings…");
  const [saving, setSaving] = useState(""), [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const items: Item[] = useMemo(() => !d ? [] : [
    ...(d.waiting ?? []).map((w) => ({ id: w.id, name: w.name, inNow: false, upcoming: 0, kind: "new" as const, status: w.active ? "New on your booking sites" : w.reason ?? "Switched off" })),
    ...d.rows.filter((r) => !r.on && r.reason === "Over your plan").map((r) => ({ id: r.id, name: r.name, inNow: false, upcoming: r.upcoming, kind: "paused" as const, status: "Paused: your plan is full" })),
    ...d.rows.filter((r) => r.on).map((r) => ({ id: r.id, name: r.name, inNow: true, upcoming: r.upcoming, kind: "live" as const, status: r.upcoming ? `Live · ${r.upcoming} upcoming booking${r.upcoming === 1 ? "" : "s"}` : "Live" })),
  ], [d]);
  const reset = useCallback((x: Data) => { setD(x); setWant({}); }, []);
  const load = useCallback(async () => { reset(await api<Data>("/api/staff/live-listings")); }, [reset]);

  // After signing in to Airbnb: bring everything in, then keep checking while Repull finishes importing.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return; started.current = true;
    (async () => {
      try {
        if (new URLSearchParams(window.location.search).get("sites") === "back") {
          window.history.replaceState(null, "", window.location.pathname);
          setLoading("Bringing in your listings from Airbnb…");
          await api("/api/channels/sites", { body: { action: "sync" } }).catch(() => null);
          for (let i = 0; i < 6; i++) {
            const x = await api<Data>("/api/staff/live-listings", { body: { action: "refresh" } });
            reset(x);
            if (x.waiting?.length || i === 5) break;
            setLoading(`Checking for new listings… (${(i + 1) * 20}s)`);
            await new Promise((res) => setTimeout(res, 20000));
          }
        } else await load();
      } catch (e) { setNote({ ok: false, text: (e as Error).message }); }
      setLoading("");
    })();
  }, [load, reset]);

  const isOn = (it: Item) => want[it.id] ?? it.inNow;
  const adding = items.filter((it) => !it.inNow && isOn(it));
  const removing = items.filter((it) => it.inNow && !isOn(it));
  const liveAfter = items.filter(isOn).length;
  const spare = d?.managed && d.slots !== null ? Math.max(0, d.slots - items.filter((i) => i.inNow).length + removing.length) : null;
  const extraPaid = spare === null ? 0 : Math.max(0, adding.length - spare);
  const shown = items.filter((it) => !q.trim() || it.name.toLowerCase().includes(q.trim().toLowerCase()));
  const changes = adding.length + removing.length;

  async function save() {
    setConfirm(false); setNote(null);
    const done: string[] = [], failed: string[] = [];
    // Removals first, so freed places can be used by the listings being added.
    for (const it of [...removing, ...adding]) {
      setSaving(`${it.inNow ? "Removing" : "Adding"} ${it.name}…`);
      try {
        if (it.inNow) await api("/api/staff/live-listings", { body: { id: it.id, remove: true } });
        else if (it.kind === "new") {
          try { await api("/api/staff/live-listings", { body: { action: "add-waiting", id: it.id } }); }
          catch (e) { if (d?.addPrice && /pay for|plan/i.test((e as Error).message)) await api("/api/staff/live-listings", { body: { id: it.id, add: true } }); else throw e; }
        } else await api("/api/staff/live-listings", { body: { id: it.id, add: true } });
        done.push(it.name);
      } catch (e) { failed.push(`${it.name}: ${(e as Error).message}`); }
    }
    setSaving("");
    await load().catch(() => null);
    setNote(failed.length ? { ok: false, text: `${done.length ? `Saved ${done.length}. ` : ""}Couldn't change ${failed.join("; ")}` }
      : { ok: true, text: `Saved. ${adding.length ? `${adding.length} added` : ""}${adding.length && removing.length ? ", " : ""}${removing.length ? `${removing.length} removed` : ""}.` });
  }
  async function signIn() {
    setSaving("Opening Airbnb…");
    try { const r = await api<{ url?: string }>("/api/channels/sites", { body: { action: "connect", provider: "airbnb", back: "listings" } }); if (r.url) window.location.href = r.url; }
    catch (e) { setNote({ ok: false, text: (e as Error).message }); setSaving(""); }
  }

  return (
    <>
      <header className="lpk-head">
        <Link href="/staff/integrations" className="muted small">← Integrations</Link>
        <h1>Choose your listings</h1>
        <p className="muted">Tick the listings you want in TrustiHost. Untick any you want to remove. Then tap <b>Save</b>.</p>
      </header>

      {loading && <p className="ll-banner"><span className="ll-spin" aria-hidden="true" />{loading}</p>}
      {note && <p className={`ll-banner ${note.ok ? "ok" : "bad"}`}>{note.ok ? "✓ " : ""}{note.text}<button className="ll-x" aria-label="Dismiss" onClick={() => setNote(null)}>×</button></p>}

      {d && <section className="lpk">
        <div className="lpk-tools">
          <span className="muted small"><b>{items.filter((i) => i.inNow).length}</b> in TrustiHost{items.some((i) => !i.inNow) ? <> · <b>{items.filter((i) => !i.inNow).length}</b> not added</> : ""}{d.managed && d.slots !== null ? ` · plan covers ${d.slots}` : ""}</span>
          {items.length > 8 && <input className="ll-search" type="search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search listings" />}
        </div>
        {!items.length && !loading && <div className="ll-empty"><b>No listings yet</b><span className="muted small">Sign in to Airbnb to bring your listings in.</span></div>}
        <ul className="lpk-list">
          {shown.map((it) => {
            const on = isOn(it), changed = on !== it.inNow;
            return <li key={it.id}>
              <label className={`lpk-row${on ? " on" : ""}${changed ? " changed" : ""}`}>
                <input type="checkbox" checked={on} disabled={!!saving} onChange={(e) => setWant((w) => ({ ...w, [it.id]: e.target.checked }))} />
                <span className="lpk-box" aria-hidden="true" />
                <span className="grow"><b>{it.name}</b><small>{changed ? (on ? "Will be added" : "Will be removed") : it.status}</small></span>
                {it.kind === "new" && !changed && <span className="lpk-tag">New</span>}
              </label>
            </li>;
          })}
        </ul>
        <p className="muted small" style={{ margin: 0 }}>Missing one? <button className="linkish" disabled={!!saving} onClick={signIn}>Sign in to Airbnb again</button> to bring every listing in.</p>
      </section>}

      {changes > 0 && <div className="lpk-bar">
        <div className="grow">
          <b>{adding.length ? `Add ${adding.length}` : ""}{adding.length && removing.length ? " · " : ""}{removing.length ? `Remove ${removing.length}` : ""}</b>
          <small>{d?.addPrice ? (extraPaid ? `Your plan goes up by ${extraPaid} (${d.addPrice} a month each)` : removing.length > adding.length ? `Your plan goes down by ${removing.length - adding.length} from your next bill` : "No change to your plan") : `${liveAfter} listing${liveAfter === 1 ? "" : "s"} live after saving`}</small>
        </div>
        <button className="btn" disabled={!!saving} onClick={() => setWant({})}>Undo</button>
        <button className="btn primary" disabled={!!saving || (native && extraPaid > 0)} onClick={() => setConfirm(true)}>{saving ? "Saving…" : "Save"}</button>
      </div>}
      {saving && <p className="ll-banner"><span className="ll-spin" aria-hidden="true" />{saving}</p>}

      {confirm && <div className="ll-modal" role="dialog" aria-modal="true" aria-labelledby="lp-ok" onClick={() => setConfirm(false)}>
        <div className="ll-card" onClick={(e) => e.stopPropagation()}>
          <h4 id="lp-ok">Save these changes?</h4>
          <ul>
            {adding.length > 0 && <li><b>Adding:</b> {adding.map((a) => a.name).join(", ")}. {adding.length === 1 ? "It goes" : "They go"} live on Airbnb, Booking.com and Vrbo.</li>}
            {removing.length > 0 && <li><b>Removing:</b> {removing.map((a) => a.name).join(", ")}. {removing.length === 1 ? "It goes" : "They go"} offline on every booking site and {removing.length === 1 ? "is" : "are"} hidden in TrustiHost. Past bookings are kept.</li>}
            {extraPaid > 0 && d?.addPrice && <li>Your plan goes up by {extraPaid} listing{extraPaid === 1 ? "" : "s"} ({d.addPrice} a month each). You&apos;re charged for the rest of this month now.</li>}
            {d?.addPrice && removing.length > adding.length && <li>Your plan goes down by {removing.length - adding.length}, from your next bill.</li>}
          </ul>
          <div className="ll-foot"><button className="btn" onClick={() => setConfirm(false)}>Cancel</button><button className="btn primary" onClick={save}>Save changes</button></div>
        </div>
      </div>}
    </>
  );
}
