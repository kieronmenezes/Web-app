"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/components/client";
import { useNativeApp } from "@/components/app-mode";

type Row = { id: string; name: string; on: boolean; choice: "on" | "off" | null; upcoming: number; reason: string | null };
type Data = { managed: boolean; slots: number | null; rows: Row[] } | null;

/** The host picks which of their booking-site listings are live under their TrustiHost plan. */
export default function LiveListings() {
  const [d, setD] = useState<Data | undefined>(undefined);
  const native = useNativeApp();
  const [busy, setBusy] = useState(""), [err, setErr] = useState(""), [msg, setMsg] = useState("");
  const load = useCallback(() => api<Data>("/api/staff/live-listings").then(setD).catch((e) => { setErr(e.message); setD(null); }), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (d && typeof window !== "undefined" && window.location.hash === "#live-listings") document.getElementById("live-listings")?.scrollIntoView({ behavior: "smooth" }); }, [d]);

  async function choose(r: Row, choice: Row["choice"]) {
    setBusy(r.id); setErr(""); setMsg("");
    try {
      const x = await api<NonNullable<Data> & { result: { switchedOn: number; switchedOff: number } | null }>("/api/staff/live-listings", { body: { id: r.id, choice } });
      setD(x);
      const on = x.rows.find((y) => y.id === r.id)?.on;
      setMsg(`${r.name}: ${choice === "on" ? "kept live" : choice === "off" ? "switched off" : "left to TrustiHost"}${on === undefined ? "" : on ? ". It's live on the booking sites." : ". It's paused on the booking sites."}`);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }

  if (d === undefined) return null;
  if (!d || !d.rows.length) return null;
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
      {d.managed && d.slots !== null && <div className="lv-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, (live / Math.max(1, d.slots)) * 100)}%` }} /></div>}
      {paused > 0 && <p className="callout small">{paused} listing{paused === 1 ? " is" : "s are"} paused because you have more than your plan covers. Switch another off{native ? ", or add listings to your plan on the TrustiHost website" : <>, or <Link href="/staff/billing">add listings in Billing</Link></>}.</p>}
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
          </div>
        ))}
      </div>
      {msg && <p className="callout small ok">{msg}</p>}
      {err && <p className="callout small">{err}</p>}
    </div>
  );
}
