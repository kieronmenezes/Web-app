"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";

import { LandlordForm, type L, type P } from "./LandlordForm";

export default function LandlordsPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="col ios cl">{me.is_admin ? <Landlords /> : <p className="callout">Only admins can manage landlords.</p>}</div></main>}</StaffGate>;
}

function Landlords() {
  const [d, setD] = useState<{ landlords: L[]; properties: P[] } | null>(null);
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { api<{ landlords: L[]; properties: P[] }>("/api/staff/landlords").then((r) => { setD(r); if (!r.landlords.length) setAdding(true); }).catch((e) => setErr(e.message)); }, []);
  if (!d) return err ? <p className="callout">{err}</p> : <p className="muted">Loading…</p>;
  const name = new Map(d.properties.map((p) => [p.id, p.name]));
  return (<>
    <div className="cl-head">
      <div className="grow"><span className="label">Landlord Portal</span><h1>Landlords</h1>
        <p className="muted">Give the owners of the homes you manage their own sign-in. They see only their homes: who&apos;s staying, what each stay paid, and a monthly statement with your fee as a percentage of every guest.</p></div>
      {!adding && <div className="cl-actions"><button className="ios-btn" onClick={() => setAdding(true)}>+ Add a landlord</button></div>}
    </div>
    {adding && <LandlordForm properties={d.properties} onCancel={d.landlords.length ? () => setAdding(false) : undefined} />}
    {d.landlords.length > 0 && <div className="ios-group">
      {d.landlords.map((l) => (
        <Link key={l.id} href={`/staff/landlords/${l.id}`} className="ios-cell ll-month">
          <span className="cl-avatar" aria-hidden="true">{l.name.replace(/[^A-Za-z ]/g, "").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "L"}</span>
          <span className="grow"><b>{l.name}</b><span className="muted small">{l.properties.length ? l.properties.map((p) => name.get(p)).join(", ") : "No homes linked"}</span></span>
          <span className="ios-pill">{l.fee_percent}% fee</span>
          <span className={`ios-pill ${l.has_login ? "inv-pill paid" : l.invited ? "inv-pill sent" : ""}`}>{l.has_login ? "Signed up" : l.invited ? "Invited" : "Not invited"}</span>
          <span aria-hidden="true">›</span>
        </Link>
      ))}
    </div>}
  </>);
}

