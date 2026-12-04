"use client";
import { useEffect, useState } from "react";
import { api } from "@/components/client";

/** Every host a cleaner or maintenance company works for. One sign-in covers them all. */
export default function HostsCard({ kind }: { kind: "cleaning" | "maintenance" }) {
  const work = kind === "cleaning" ? "clean" : "do maintenance";
  const [hosts, setHosts] = useState<{ as: string; host: string; current: boolean }[] | null>(null);
  const [err, setErr] = useState("");
  const [leaving, setLeaving] = useState<string | null>(null);
  const load = () => api<{ hosts: { as: string; host: string; current: boolean }[] }>("/api/cleaning/hosts").then((r) => setHosts(r.hosts)).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  if (!hosts) return null;
  return (
    <section className="ios-card">
      <h3>Hosts you {work} for</h3>
      <p className="muted small">{hosts.length > 1 ? kind === "cleaning" ? "You see all of their cleans and messages in one place, with one sign-in." : "You see all of their jobs in one list, with one sign-in." : `When another TrustiHost host adds you with this email${kind === "cleaning" ? " or mobile number" : ""}, their ${kind === "cleaning" ? "cleans" : "jobs"} appear here too. You keep the same sign-in.`}</p>
      <div className="ios-group">
        {hosts.map((h) => (
          <div key={h.as} className="ios-cell cl-person cl-hostrow">
            <span className="cl-avatar" aria-hidden="true">{h.host.replace(/[^A-Za-z ]/g, "").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "H"}</span>
            <span className="grow"><b>{h.host}</b></span>
            {hosts.length > 1 && (leaving === h.as
              ? <div className="cl-person-acts"><span className="small grow">Stop working for {h.host}? You won&apos;t see their {kind === "cleaning" ? "cleans" : "jobs"} any more. They can add you again.</span>
                  <button className="ios-act" onClick={async () => { try { await api(`/api/cleaning/hosts?as=${h.as}`, { method: "DELETE" }); window.location.reload(); } catch (e) { setErr((e as Error).message); } }}>Leave</button>
                  <button className="ios-act" onClick={() => setLeaving(null)}>Cancel</button></div>
              : <button className="ios-act" onClick={() => setLeaving(h.as)}>Leave</button>)}
          </div>
        ))}
      </div>
      {err && <p className="callout">{err}</p>}
    </section>
  );
}
