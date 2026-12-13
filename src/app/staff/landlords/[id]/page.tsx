"use client";
import { confirmBox } from "@/lib/dialog";
import Link from "next/link";
import { Suspense, use, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";
import StatementPaper, { CHANNEL, cash, dayLabel, monthLabel, type SData } from "@/components/StatementPaper";
import { LandlordForm, type L, type P } from "../LandlordForm";

export default function LandlordPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <StaffGate>{(me) => <main className="wrap"><div className="col ios cl inv-wide">{me.is_admin ? <Suspense><One id={id} /></Suspense> : <p className="callout">Only admins can manage landlords.</p>}</div></main>}</StaffGate>;
}

type D = { landlord: L; properties: P[]; statements: { month: string; net: number; gross: number; currency: string; sent_at: string }[] };
const thisMonth = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" }).slice(0, 7);
const shift = (m: string, n: number) => { const [y, mo] = m.split("-").map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7); };

function One({ id }: { id: string }) {
  const q = useSearchParams(); const router = useRouter();
  const [d, setD] = useState<D | null>(null);
  const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const [edit, setEdit] = useState(false);
  const [month, setMonth] = useState(q.get("month") || shift(thisMonth(), -1));
  const load = useCallback(() => api<D>(`/api/staff/landlords/${id}`).then(setD).catch((e) => setErr(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  if (!d) return err ? <p className="callout">{err}</p> : <p className="muted">Loading…</p>;
  const l = d.landlord;
  const homes = d.properties.filter((p) => l.properties.includes(p.id)).map((p) => p.name);

  async function invite(text: boolean) {
    setErr(""); setMsg("");
    try {
      const r = await api<{ link?: string; texted?: boolean }>(`/api/staff/landlords/${id}/invite`, { body: { text } });
      if (r.texted) setMsg(`Invite texted to ${l.phone}.`);
      else if (r.link) { await navigator.clipboard.writeText(r.link).catch(() => {}); setMsg(`Invite link copied. Send it to ${l.name.split(" ")[0]}; it doesn't expire, and they can tap it again later to sign in: ${r.link}`); }
      load();
    } catch (x) { setErr((x as Error).message); }
  }
  async function remove() {
    if (!(await confirmBox(`Remove ${l.name}? Their sign-in stops working and their homes are unlinked. Statements already sent are kept.`))) return;
    try { await api(`/api/staff/landlords/${id}`, { method: "DELETE" }); router.push("/staff/landlords"); } catch (x) { setErr((x as Error).message); }
  }

  return (<>
    <Link className="cl-back" href="/staff/landlords">‹ Landlords</Link>
    <div className="cl-head">
      <div className="grow"><span className="label">Landlord · {l.fee_percent}% fee</span><h1>{l.name}</h1><p className="muted">{homes.join(", ") || "No homes linked yet"}</p>
        <p className="muted small">Can also see: {[l.see_cleaning && "Cleaning", l.see_maintenance && "Maintenance"].filter(Boolean).join(" and ") || "stays and statements only"}</p></div>
      <div className="cl-actions"><button className="ios-btn ghost" onClick={() => setEdit(!edit)}>{edit ? "Close" : "Edit details, homes & access"}</button></div>
    </div>
    {q.get("new") && !l.has_login && <p className="callout ok" role="status">Landlord added. Now send them their invite so they can sign in.</p>}
    {edit && <LandlordForm properties={d.properties} existing={l} onSaved={() => { setEdit(false); load(); setMsg("Saved."); }} onCancel={() => setEdit(false)} />}

    <section className="ios-card">
      <h3>Their sign-in</h3>
      <p className="muted small">{l.has_login ? `${l.name.split(" ")[0]} has signed up${l.last_login_at ? ` and last signed in ${new Date(l.last_login_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}. They sign in at /landlord on your TrustiHost address with ${l.email}.`
        : !l.email ? "Add their email address (Edit details) so they can sign in." : l.invited ? "Invite sent. Waiting for them to choose a password." : "They haven't been invited yet. Send them a link to choose their password."}</p>
      {l.email && <div className="cl-actions">
        <button className="ios-act" onClick={() => invite(false)}>{l.has_login ? "New password link" : "Copy invite link"}</button>
        {l.phone && <button className="ios-act" onClick={() => invite(true)}>Text {l.has_login ? "a new password link" : "invite"} to {l.phone}</button>}
        <button className="ios-act" onClick={remove}>Remove landlord</button>
      </div>}
    </section>
    {err && <p className="callout" role="alert">{err}</p>}
    {msg && <p className="callout ok" role="status" style={{ wordBreak: "break-all" }}>{msg}</p>}

    <Statement id={id} month={month} setMonth={setMonth} sent={d.statements} onSent={load} />
  </>);
}

function Statement({ id, month, setMonth, sent, onSent }: { id: string; month: string; setMonth: (m: string) => void; sent: D["statements"]; onSent: () => void }) {
  const [s, setS] = useState<{ statement: SData; sent: SData | null; canSend: boolean } | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [names, setNames] = useState<Record<string, string>>({});
  const [err, setErr] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<{ statement: SData; sent: SData | null; canSend: boolean }>(`/api/staff/landlords/${id}/statement?month=${month}`).then((r) => {
    setS(r); setAmounts(Object.fromEntries(r.statement.lines.map((x) => [x.id, x.amount === null ? "" : (x.amount / 100).toFixed(2)])));
    setNames(Object.fromEntries(r.statement.lines.map((x) => [x.id, x.guest === "Guest" ? "" : x.guest])));
  }).catch((e) => setErr(e.message)), [id, month]);
  useEffect(() => { setS(null); setMsg(""); setErr(""); load(); }, [load]);

  async function saveLine(lineId: string) {
    const line = s?.statement.lines.find((x) => x.id === lineId); if (!line) return;
    const a = amounts[lineId] ?? "", g = names[lineId] ?? "";
    if (a === (line.amount === null ? "" : (line.amount / 100).toFixed(2)) && g === (line.guest === "Guest" ? "" : line.guest)) return;
    try { await api(`/api/staff/landlord-bookings/${lineId.split(":")[0]}`, { method: "PATCH", body: line.part ? { guest: g } : { amount: a, guest: g } }); load(); } catch (x) { setErr((x as Error).message); }
  }
  async function send(allowMissing = false) {
    setBusy(true); setErr(""); setMsg("");
    try { await api(`/api/staff/landlords/${id}/statement`, { body: { month, allowMissing } }); setMsg(`${monthLabel(month)} statement sent.`); load(); onSent(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  const st = s?.statement;
  return (<>
    <section className="ios-card">
      <div className="cl-topline">
        <h3>Monthly statement</h3>
        <div className="cl-actions">
          <button className="ios-act" aria-label="Previous month" onClick={() => setMonth(shift(month, -1))}>‹</button>
          <b style={{ alignSelf: "center", minWidth: 130, textAlign: "center" }}>{monthLabel(month)}</b>
          <button className="ios-act" aria-label="Next month" onClick={() => setMonth(shift(month, 1))} disabled={month >= thisMonth()}>›</button>
        </div>
      </div>
      <p className="muted small">Stays arriving in {monthLabel(month)}, and monthly payments due then. Calendar links from Airbnb and others don&apos;t include prices or names, so type in what each guest paid. Changes save when you leave the box.</p>
      {!st ? <p className="muted small">Loading…</p> : st.lines.length === 0 ? <p className="muted small">No stays arriving at {st.homes.join(", ") || "their homes"} in {monthLabel(month)}.</p> :
        st.lines.map((x) => (
          <div key={x.id} className={`ll-edit${x.amount === null ? " missing" : ""}`}>
            <span className="grow"><b>{x.property}</b><span className="muted small">{dayLabel(x.check_in)} – {dayLabel(x.check_out)} · {x.nights} night{x.nights === 1 ? "" : "s"}{CHANNEL[x.channel] ? ` · ${CHANNEL[x.channel]}` : ""}{x.fee !== null ? ` · fee ${cash(x.fee, st.currency)}` : ""}</span></span>
            <input className="gname" aria-label="Guest name" placeholder="Guest name" value={names[x.id] ?? ""} onChange={(e) => setNames({ ...names, [x.id]: e.target.value })} onBlur={() => saveLine(x.id)} />
            {x.part ? <span className="amt ll-monthly" title="Change the monthly rent on the booking in your calendar">{cash(x.amount, st.currency)}<small className="muted">payment {x.part.n} of {x.part.of}</small></span>
              : <input className="amt" aria-label="Guest paid" inputMode="decimal" placeholder="Paid" value={amounts[x.id] ?? ""} onChange={(e) => setAmounts({ ...amounts, [x.id]: e.target.value })} onBlur={() => saveLine(x.id)} />}
          </div>))}
      {st && st.lines.length > 0 && <div className="inv-sum"><span>Guests paid {cash(st.gross, st.currency)} · your fee {cash(st.fee, st.currency)}</span><b>{cash(st.net, st.currency)}</b></div>}
      {err && <p className="callout" role="alert">{err}</p>}
      {msg && <p className="callout ok" role="status">{msg}</p>}
      {s && (s.canSend ? <div className="cl-actions">
        <button className="ios-btn" disabled={busy || !!st?.missing} onClick={() => send()}>{busy ? "Sending…" : s.sent ? "Send updated statement" : "Send statement"}</button>
        {!!st?.missing && <button className="ios-btn ghost" disabled={busy} onClick={async () => { if ((await confirmBox(`${st.missing} stay(s) have no amount and will show as "–". Send anyway?`))) send(true); }}>Send without missing amounts</button>}
        <span className="muted small" style={{ alignSelf: "center" }}>{s.sent ? `Sent ${new Date(s.sent.issued_at!).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}.` : "Statements are sent automatically at the start of each month when every stay has an amount."}</span>
      </div> : <p className="muted small">This month isn&apos;t over yet. The statement goes out automatically at the start of next month.</p>)}
    </section>
    {st && <div className="inv-preview" style={{ position: "static" }}><span className="label">What {st.landlord.split(" ")[0]} sees</span><StatementPaper s={st} draft={!s?.canSend} /></div>}
    {sent.length > 0 && <section className="ios-card"><h3>Sent statements</h3><div className="ios-group">
      {sent.map((x) => <button key={x.month} className="ios-cell ll-month" onClick={() => { setMonth(x.month); window.scrollTo({ top: 0, behavior: "smooth" }); }}><span className="grow"><b>{monthLabel(x.month)}</b><span className="muted small">Guests paid {cash(x.gross, x.currency)}</span></span><b>{cash(x.net, x.currency)}</b></button>)}
    </div></section>}
  </>);
}
