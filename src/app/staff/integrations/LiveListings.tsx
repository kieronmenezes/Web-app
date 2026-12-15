"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/components/client";
import { useNativeApp } from "@/components/app-mode";

type Row = { id: string; name: string; on: boolean; choice: "on" | "off" | null; upcoming: number; reason: string | null };
type Waiting = { id: string; name: string; active: boolean; reason: string | null };
type Data = { managed: boolean; slots: number | null; rows: Row[]; addPrice?: string | null; waiting?: Waiting[] } | null;

/** The host picks which of their booking-site listings are live under their TrustiHost plan. */
export default function LiveListings() {
  const [d, setD] = useState<Data | undefined>(undefined);
  const native = useNativeApp();
  const [busy, setBusy] = useState(""), [err, setErr] = useState(""), [msg, setMsg] = useState("");
  const [sure, setSure] = useState(""); // the listing whose "Add to my plan" is waiting for a second tap
  const load = useCallback(() => api<Data>("/api/staff/live-listings").then(setD).catch((e) => { setErr(e.message); setD(null); }), []);
  useEffect(() => { load(); }, [load]);
  // Coming from "Before you add listings" (the host has seen what it costs): look for new listings now.
  const autoImport = useRef(false);
  useEffect(() => {
    if (autoImport.current || !d || typeof window === "undefined" || new URLSearchParams(window.location.search).get("import") !== "1") return;
    autoImport.current = true;
    window.history.replaceState(null, "", window.location.pathname + "#live-listings");
    importNew();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d]);
  // Back from the booking site's sign-in: Repull imports in the background, so keep checking for a few minutes.
  const watched = useRef(false);
  useEffect(() => {
    if (watched.current || typeof window === "undefined" || new URLSearchParams(window.location.search).get("sites") !== "back") return;
    watched.current = true;
    (async () => {
      for (let i = 0; i < 9; i++) {
        setImporting(`Bringing in your listings… (${Math.round(((i + 1) * 20) / 60 * 10) / 10} min)`);
        await new Promise((res) => setTimeout(res, 20000));
        try {
          const x = await api<NonNullable<Data>>("/api/staff/live-listings", { body: { action: "refresh" } });
          setD((old) => ({ ...x, addPrice: old?.addPrice }));
          if (i >= 2 && x.waiting?.length) break;
        } catch { /* keep trying */ }
      }
      setImporting("");
      setMsg("Done checking. Any listing on your booking sites that isn't in TrustiHost yet is listed under New listings found.");
    })();
  }, []);
  useEffect(() => { if (d && typeof window !== "undefined" && window.location.hash === "#live-listings") document.getElementById("live-listings")?.scrollIntoView({ behavior: "smooth" }); }, [d]);

  // Add a paused listing to the plan in one tap: charged now (part-month), then switched on.
  async function addToPlan(r: Row) {
    if (sure !== r.id) { setSure(r.id); return; }
    setSure("");
    setBusy(r.id); setErr(""); setMsg("");
    try {
      const x = await api<NonNullable<Data>>("/api/staff/live-listings", { body: { id: r.id, add: true } });
      setD((old) => ({ ...x, addPrice: old?.addPrice }));
      const on = x.rows.find((y) => y.id === r.id)?.on;
      setMsg(on ? `${r.name} is added to your plan and live on the booking sites.` : `${r.name} is added to your plan. It'll be live within a few minutes.`);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  // Bring in listings just created on Airbnb / Booking.com / Vrbo: ask the booking sites now, then check a few times.
  const [importing, setImporting] = useState("");
  const [reconnect, setReconnect] = useState(false);
  async function importNew() {
    setErr(""); setMsg(""); setImporting("Asking your booking sites for new listings…");
    try {
      const r = await api<{ queued: number; running: number; problems: string[] }>("/api/staff/live-listings", { body: { action: "import" } });
      if (r.problems.length && !r.queued && !r.running) { setErr(r.problems.join(" ")); setReconnect(r.problems.some((p) => /reconnect/i.test(p))); return; }
      const before = new Set(d?.rows.map((x) => x.id));
      let found: Row[] = [];
      for (let i = 0; i < 6; i++) {
        setImporting(`Looking for new listings… (${(i + 1) * 20}s)`);
        await new Promise((res) => setTimeout(res, 20000));
        const x = await api<NonNullable<Data>>("/api/staff/live-listings", { body: { action: "refresh" } });
        setD((old) => ({ ...x, addPrice: old?.addPrice }));
        found = [...x.rows.filter((y) => !before.has(y.id)), ...(x.waiting ?? []).map((w) => ({ ...w, on: w.active, choice: null, upcoming: 0 }))];
        if (found.length) break;
      }
      setMsg(found.length ? `Found ${found.length} new listing${found.length === 1 ? "" : "s"}: ${found.map((f) => f.name).join(", ")}.${found.some((f) => !f.on) ? " Add it below." : " It's live and on your calendar."}`
        : "No new listings found yet. If you've only just created it on Airbnb, try again in a few minutes. New listings are also picked up automatically once a day.");
      if (r.problems.length) setErr(r.problems.join(" "));
    } catch (e) { setErr((e as Error).message); } finally { setImporting(""); }
  }
  // Take a listing off TrustiHost: two taps, then switched off everywhere and one fewer listing on the bill.
  const [removing, setRemoving] = useState("");
  async function remove(r: Row) {
    if (removing !== r.id) { setRemoving(r.id); return; }
    setRemoving(""); setBusy(r.id); setErr(""); setMsg("");
    try {
      const x = await api<NonNullable<Data> & { lowered: boolean }>("/api/staff/live-listings", { body: { id: r.id, remove: true } });
      setD((old) => ({ ...x, addPrice: old?.addPrice }));
      setMsg(`${r.name} is switched off on every booking site and hidden in TrustiHost${x.lowered ? `, and your plan is one listing lower (${d?.addPrice ?? "one listing"} a month less, credited on your next bill)` : ""}. Its past bookings are kept. Tap Keep live to bring it back.`);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  async function addWaiting(w: Waiting) {
    setBusy(w.id); setErr(""); setMsg("");
    try {
      const x = await api<NonNullable<Data>>("/api/staff/live-listings", { body: { action: "add-waiting", id: w.id } });
      setD((old) => ({ ...x, addPrice: old?.addPrice }));
      setMsg(`${w.name} is added to TrustiHost${x.rows.find((r) => r.id === w.id)?.on ? " and live on the booking sites" : ""}. It's on your calendar and listings.`);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  async function choose(r: Row, choice: Row["choice"]) {
    setBusy(r.id); setErr(""); setMsg("");
    try {
      const x = await api<NonNullable<Data> & { result: { switchedOn: number; switchedOff: number } | null }>("/api/staff/live-listings", { body: { id: r.id, choice } });
      setD((old) => ({ ...x, addPrice: old?.addPrice }));
      const on = x.rows.find((y) => y.id === r.id)?.on;
      setMsg(`${r.name}: ${choice === "on" ? "kept live" : choice === "off" ? "switched off" : "left to TrustiHost"}${on === undefined ? "" : on ? ". It's live on the booking sites." : ". It's paused on the booking sites."}`);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }

  if (d === undefined) return null;
  if (!d) return null;
  const live = d.rows.filter((r) => r.on).length, picked = d.rows.filter((r) => r.choice === "on").length;
  const paused = d.rows.filter((r) => !r.on && r.reason === "Over your plan").length;
  return (
    <div className="ig-sync lv" id="live-listings">
      <div className="lv-head">
        <div className="grow"><h3>Live on the booking sites</h3>
          <p className="muted small">{d.managed
            ? "Your plan covers a set number of listings. Pick the ones that must stay live; TrustiHost fills any spare places with the listings that have upcoming bookings. Paused listings stay connected but don't sync."
            : "Every listing on this account stays live: it isn't limited."}</p></div>
        {d.managed && d.slots !== null && <div className="lv-meter" aria-label={`${live} of ${d.slots} live`}>
          <b>{live}<span>/{d.slots}</span></b><small>live</small></div>}
      </div>
      <div className="lv-actions">
        <Link className="btn small primary" aria-disabled={!!importing || !!busy} href="/staff/integrations/add-listings?via=import">{importing ? "Looking…" : "+ Import new listings"}</Link>
        <span className="muted small">{importing || "Created a listing on Airbnb, Booking.com or Vrbo? Bring it in now."}</span>
        {!importing && <Link className="linkish small" href="/staff/integrations/add-listings?via=signin&provider=airbnb">Or sign in to Airbnb again to bring every listing in</Link>}
      </div>
      {reconnect && <p className="callout small">Airbnb has disconnected. <Link className="btn small primary" href="/staff/integrations/add-listings?via=signin&provider=airbnb">Reconnect Airbnb</Link> Signing in again also brings in all your listings.</p>}
      {d.managed && d.slots !== null && <div className="lv-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, (live / Math.max(1, d.slots)) * 100)}%` }} /></div>}
      {paused > 0 && <p className="callout small">{paused} listing{paused === 1 ? " is" : "s are"} paused because you have more than your plan covers. {native ? "Switch another off, or add listings to your plan on the TrustiHost website" : <>Tap <b>Add to my plan</b> next to it, or switch another listing off</>}.</p>}
      {!!d.waiting?.length && <div className="lv-waiting">
        <b>New listings found ({d.waiting.length})</b>
        <p className="muted small">These are on your booking sites but not in TrustiHost yet. Add the ones you want{d.addPrice ? `: each one beyond your plan adds ${d.addPrice} a month` : ""}.</p>
        {d.waiting.map((w) => <div key={w.id} className="lv-row">
          <span className="lv-dot held" aria-hidden="true" />
          <div className="grow"><b>{w.name}</b><span className="muted small">{w.active ? "Ready to add" : w.reason ?? "Switched off"}</span></div>
          <button className="btn small primary" disabled={!!busy} onClick={() => addWaiting(w)}>{busy === w.id ? "Adding…" : "Add to TrustiHost"}</button>
        </div>)}
      </div>}
      <div className="lv-list">
        {d.rows.map((r) => (
          <div key={r.id} className={`lv-row${r.on ? " on" : ""}`}>
            <span className={`lv-dot${r.on ? " on" : r.reason === "Over your plan" ? " held" : ""}`} aria-hidden="true" />
            <div className="grow"><b>{r.name}</b>
              <span className="muted small">{r.on ? "Live" : r.reason ?? "Paused"}{r.upcoming ? ` · ${r.upcoming} upcoming booking${r.upcoming === 1 ? "" : "s"}` : ""}</span></div>
            {d.managed && <div className="lv-pick" role="group" aria-label={`${r.name}: live on the booking sites`}>
              <button aria-pressed={r.choice === null} disabled={!!busy} onClick={() => choose(r, null)} title="TrustiHost decides">Auto</button>
              <button aria-pressed={r.choice === "on"} disabled={!!busy || (r.choice !== "on" && d.slots !== null && picked >= d.slots)} onClick={() => choose(r, "on")}>Keep live</button>
              <button aria-pressed={r.choice === "off"} disabled={!!busy} onClick={() => choose(r, "off")}>Off</button>
            </div>}
            {d.managed && r.reason !== "Switched off" &&
              <div className="lv-addwrap"><button className="btn small lv-remove" disabled={!!busy} onClick={() => remove(r)}>{removing === r.id ? "Confirm remove" : "Remove"}</button>
                {removing === r.id && <small className="muted">Switches it off everywhere{d.addPrice ? " and lowers your plan" : ""}. <button type="button" className="linkish" onClick={() => setRemoving("")}>Cancel</button></small>}</div>}
            {d.managed && !r.on && r.reason === "Over your plan" && d.addPrice && !native &&
              <div className="lv-addwrap">
                <button className="btn small primary lv-add" disabled={!!busy} onClick={() => addToPlan(r)}>{busy === r.id ? "Adding…" : sure === r.id ? `Confirm · ${d.addPrice}/mo` : `Add to my plan · ${d.addPrice}/mo`}</button>
                {sure === r.id && <small className="muted">You&apos;re charged for the rest of this month now. <button type="button" className="linkish" onClick={() => setSure("")}>Cancel</button></small>}
              </div>}
          </div>
        ))}
      </div>
      {msg && <p className="callout small ok">{msg}</p>}
      {err && <p className="callout small">{err}</p>}
    </div>
  );
}
