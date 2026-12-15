"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/components/client";

type Data = { managed: boolean; slots: number | null; rows: { on: boolean }[]; waiting?: unknown[] } | null;

/** Integrations: a small "Your listings" card. Adding and removing listings happens on its own page. */
export default function LiveListings() {
  const [d, setD] = useState<Data | undefined>(undefined);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  useEffect(() => { api<Data>("/api/staff/live-listings").then(setD).catch(() => setD(null)); }, []);
  if (!d) return null;
  const live = d.rows.filter((r) => r.on).length, waiting = d.waiting?.length ?? 0;
  // Import new listings: sign in to Airbnb (through Repull), then pick listings on the listings page.
  async function importNew() {
    setBusy(true); setErr("");
    try { const r = await api<{ url?: string }>("/api/channels/sites", { body: { action: "connect", provider: "airbnb", back: "listings" } }); if (r.url) window.location.href = r.url; else throw new Error("Airbnb's sign-in couldn't be opened."); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <section className="ll-card-sm" id="live-listings">
      <div className="grow">
        <h3>Your listings</h3>
        <p className="muted small"><b>{live}</b> live{d.managed && d.slots !== null ? ` of ${d.slots} on your plan` : ""}{waiting ? <> · <b className="ll-hot">{waiting} ready to add</b></> : ""}</p>
      </div>
      <div className="ll-btns">
        <Link className="btn" href="/staff/integrations/listings">Choose listings</Link>
        <button className="btn primary" disabled={busy} onClick={importNew}>{busy ? "Opening Airbnb…" : "Import new listings"}</button>
      </div>
      {err && <p className="callout small" style={{ width: "100%" }}>{err}</p>}
    </section>
  );
}
