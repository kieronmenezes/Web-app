"use client";
import { useState } from "react";
import { api } from "@/components/client";

/** "Pay deposit" / "Pay in full" on the guest's booking page: opens Stripe's secure payment page. */
export default function PayButtons({ site, token, full, deposit }: { site: string; token: string; full: string; deposit: string | null }) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const pay = async (dep: boolean) => {
    setBusy(dep ? "dep" : "full"); setErr("");
    try { const r = await api<{ url: string }>("/api/site/pay", { body: { site, token, deposit: dep } }); window.location.href = r.url; }
    catch (e) { setErr((e as Error).message); setBusy(""); }
  };
  return <div className="st-paybox">
    <div className="st-row-btns">
      {deposit && <button type="button" className="st-btn" disabled={!!busy} onClick={() => pay(true)}>{busy === "dep" ? "Opening…" : `Pay deposit ${deposit}`}</button>}
      <button type="button" className={`st-btn${deposit ? " ghost" : ""}`} disabled={!!busy} onClick={() => pay(false)}>{busy === "full" ? "Opening…" : `Pay ${full} by card`}</button>
    </div>
    <p className="st-small st-muted">Secure card payment by Stripe. You&apos;ll get a receipt and invoice by email.</p>
    {err && <p className="st-err">{err}</p>}
  </div>;
}
