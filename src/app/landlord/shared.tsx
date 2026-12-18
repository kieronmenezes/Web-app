"use client";
import type { Pitch } from "@/components/AuthShell";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/components/client";

export type Me = { name: string; email: string; host: string; fee_percent: number; currency: string; see_cleaning?: boolean; see_maintenance?: boolean };
export type Stay = { id: string; property: string; channel: string; check_in: string; check_out: string; nights: number; guests: number | null; guest: string; amount: number | null; monthly?: number | null; currency: string; when: "past" | "now" | "upcoming" };


/** The bar along the top of every Landlord Portal page. */
export function Top({ me }: { me: Me }) {
  return (
    <header className="ll-top ll-bar">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <a href="/landlord" className="ll-logo" aria-label="Landlord Portal home"><img src="/logo-white.png" alt="TrustiHost" width={130} height={24} /></a>
      <span className="ll-bar-who"><b>Landlord Portal</b><small>{me.host}</small></span>
      <button className="ll-out" onClick={async () => { await api("/api/landlord/logout", { method: "POST" }).catch(() => {}); window.location.href = "/landlord"; }}>Sign out</button>
    </header>
  );
}

/** Loads the signed-in landlord (or sends them to sign in), then a page's data. */
export function useLandlord<T>(url: string | null) {
  const [me, setMe] = useState<Me | null>(null);
  const [d, setD] = useState<T | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { api<{ me: Me | null }>("/api/landlord/me").then((r) => { if (!r.me) window.location.href = "/landlord"; else setMe(r.me); }).catch((e) => setErr(e.message)); }, []);
  useEffect(() => { if (me && url) api<T>(url).then(setD).catch((e) => setErr(e.message)); }, [me, url]);
  return { me, d, err };
}

/** Links between the Landlord Portal's pages (Cleaning and Maintenance only when the host has shared them). */
export function LandlordNav({ me, at }: { me: Me; at: string }) {
  const items: [string, string][] = [["/landlord", "Home"], ["/landlord/insights", "Insights"], ...(me.see_cleaning ? [["/landlord/cleaning", "Cleaning"] as [string, string]] : []), ...(me.see_maintenance ? [["/landlord/maintenance", "Maintenance"] as [string, string]] : [])];
  return <nav className="pp-kinds ll-nav" aria-label="Landlord Portal">{items.map(([href, label]) => <Link key={href} href={href} aria-current={href === at ? "page" : undefined}>{label}</Link>)}</nav>;
}

/* The landlord sign-in screens */
export const LANDLORD_PITCH: Pitch = {
  chip: "Landlord Portal", title: "Your home, your income.", glow: "Always in plain sight.",
  feats: [["Who's staying", "Current and upcoming stays at your home"], ["What each stay paid", "Every booking, fee and payout, line by line"],
    ["Monthly statements", "Sent to you when each month closes"], ["Cleaning & maintenance", "See the work done to keep your home right"]],
};
export const LANDLORD_FOOT = "Private to you · Only you and your property manager can see this";
