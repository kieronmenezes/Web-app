"use client";
import { api } from "@/components/client";

export type Me = { name: string; email: string; host: string; fee_percent: number; currency: string };
export type Stay = { id: string; property: string; channel: string; check_in: string; check_out: string; nights: number; guests: number | null; guest: string; amount: number | null; monthly?: number | null; currency: string; when: "past" | "now" | "upcoming" };

const initials = (s: string) => s.replace(/[^A-Za-z ]/g, "").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "•";

/** The bar along the top of every Landlord Portal page. */
export function Top({ me }: { me: Me }) {
  return (
    <header className="ll-top">
      <a href="/landlord" className="ll-brand" style={{ textDecoration: "none", color: "inherit" }}><span className="inv-mono">{initials(me.host)}</span><span>{me.host}<span className="muted small" style={{ display: "block", fontWeight: 600 }}>Landlord Portal</span></span></a>
      <span className="cl-actions"><span className="muted small" style={{ alignSelf: "center" }}>{me.name}</span>
        <button className="ios-act" onClick={async () => { await api("/api/landlord/logout", { method: "POST" }).catch(() => {}); window.location.href = "/landlord"; }}>Sign out</button></span>
    </header>
  );
}
