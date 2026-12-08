"use client";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";
import { Sheet } from "../onboarding/kit";

type Status = "paid" | "unpaid" | "problem";
type Bill = {
  id: string; property_id: string | null; place: string; service: string; supplier: string; account_ref: string; payer: string;
  frequency: string; usual: number | null; first_due: string | null; from_onboarding: boolean; has_login: boolean;
  due_on: string; status: Status; overdue: boolean; amount: number | null; note: string; paid_on: string | null; updated_by: string;
};
type Totals = { paid: { n: number; amount: number }; unpaid: { n: number; amount: number }; problem: { n: number; amount: number }; overdue: number; all: number };
type Resp = { month: string; bills: Bill[]; totals: Totals; stopped: number; added: number; properties: { id: string; name: string }[]; services: string[]; frequencies: string[] };
type Filter = "all" | "unpaid" | "problem" | "paid";

/** Green when paid, red when not, amber when something went wrong (a declined payment, a dispute...). */
const LOOK: Record<Status, { label: string; cls: string }> = {
  paid: { label: "Paid", cls: "bl-paid" }, unpaid: { label: "Not paid", cls: "bl-unpaid" }, problem: { label: "Problem", cls: "bl-problem" },
};
const OFTEN: Record<string, string> = { monthly: "Monthly", quarterly: "Every 3 months", yearly: "Yearly", once: "One-off" };
const PAYERS = ["Host", "Landlord", "Included in rent", "Guest / tenant"];
const gbp = (n: number | null | undefined) => (n == null ? "" : `£${n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const day = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const monthName = (m: string) => new Date(m + "-01T12:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const shift = (m: string, by: number) => { const [y, mm] = m.split("-").map(Number); const d = new Date(Date.UTC(y, mm - 1 + by, 1)); return d.toISOString().slice(0, 7); };
const thisMonth = () => new Date().toISOString().slice(0, 7);

export default function BillsPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="wide ios bl-page">
    {me.is_admin ? <Suspense fallback={<p className="muted">Loading…</p>}><Board /></Suspense>
      : <section className="ios-card"><h1>Bills</h1><p className="muted">Only admins can see bills, because they hold amounts and supplier logins. Ask an admin for access.</p></section>}
  </div></main>}</StaffGate>;
}

function Board() {
  const params = useSearchParams();
  const router = useRouter();
  const month = /^\d{4}-\d{2}$/.test(params?.get("m") ?? "") ? params!.get("m")! : thisMonth();
  const [d, setD] = useState<Resp | null>(null);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [place, setPlace] = useState("");
  const [open, setOpen] = useState<string | null>(params?.get("b") ?? null);
  const [editing, setEditing] = useState<Bill | "new" | null>(null);
  const load = useCallback(() => api<Resp>(`/api/bills?m=${month}`).then((r) => { setD(r); setErr(""); }).catch((e) => setErr(e.message)), [month]);
  useEffect(() => { load(); }, [load]);
  const go = (m: string) => router.replace(`/bills?m=${m}`, { scroll: false });

  const places = useMemo(() => [...new Set((d?.bills ?? []).map((b) => b.place))].sort(), [d]);
  const shown = (d?.bills ?? []).filter((b) => (filter === "all" || b.status === filter) && (!place || b.place === place));
  const groups = places.filter((p) => !place || p === place).map((p) => ({ place: p, bills: shown.filter((b) => b.place === p) })).filter((g) => g.bills.length);

  return (
    <div className="col" style={{ gap: 16 }}>
      <header className="bl-head">
        <div className="grow"><h1>Bills</h1><p className="muted">Every property&apos;s bills, month by month. Tap a bill to mark it paid, not paid or a problem.</p></div>
        <button className="btn primary small" onClick={() => setEditing("new")}>+ Add a bill</button>
      </header>

      <div className="bl-month" role="group" aria-label="Month">
        <button onClick={() => go(shift(month, -1))} aria-label="Previous month">‹</button>
        <b>{monthName(month)}</b>
        <button onClick={() => go(shift(month, 1))} aria-label="Next month">›</button>
        {month !== thisMonth() && <button className="bl-today" onClick={() => go(thisMonth())}>This month</button>}
      </div>

      {err && <p className="callout">{err}</p>}
      {!d ? <p className="muted">Loading…</p> : <>
        {d.added > 0 && <p className="callout ok">Brought in {d.added} bill{d.added === 1 ? "" : "s"} from Property Onboarding. Add the usual amount and due date to each so we can remind you.</p>}

        <div className="bl-tiles">
          <Tile cls="bl-paid" label="Paid" n={d.totals.paid.n} amount={d.totals.paid.amount} on={filter === "paid"} onClick={() => setFilter(filter === "paid" ? "all" : "paid")} />
          <Tile cls="bl-unpaid" label="Not paid" n={d.totals.unpaid.n} amount={d.totals.unpaid.amount} extra={d.totals.overdue ? `${d.totals.overdue} overdue` : undefined} on={filter === "unpaid"} onClick={() => setFilter(filter === "unpaid" ? "all" : "unpaid")} />
          <Tile cls="bl-problem" label="Problems" n={d.totals.problem.n} amount={d.totals.problem.amount} on={filter === "problem"} onClick={() => setFilter(filter === "problem" ? "all" : "problem")} />
          <div className="bl-tile bl-total"><span>This month</span><b>{gbp(d.totals.all) || "£0.00"}</b><small>{d.bills.length} bill{d.bills.length === 1 ? "" : "s"}</small></div>
        </div>

        {d.bills.length > 0 && <div className="bl-filters">
          <div className="ib-filters" role="group" aria-label="Show">
            {([["all", "All"], ["unpaid", "Not paid"], ["problem", "Problems"], ["paid", "Paid"]] as [Filter, string][]).map(([k, l]) =>
              <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}
          </div>
          {places.length > 1 && <select aria-label="Property" value={place} onChange={(e) => setPlace(e.target.value)}>
            <option value="">All properties</option>{places.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>}
        </div>}

        {d.bills.length === 0 ? (
          <section className="ios-card bl-empty">
            <b>No bills for {monthName(month)} yet</b>
            <p className="muted">Bill providers you collect in <Link href="/onboarding">Property Onboarding</Link> appear here automatically. You can also add a bill yourself.</p>
            <button className="btn primary small" onClick={() => setEditing("new")}>+ Add a bill</button>
          </section>
        ) : groups.length === 0 ? <p className="muted">Nothing matches. <button className="ap-link" onClick={() => { setFilter("all"); setPlace(""); }}>Show all</button></p>
          : groups.map((g) => (
            <section key={g.place} className="bl-group">
              <h2>{g.place}<span className="muted small"> · {g.bills.length} bill{g.bills.length === 1 ? "" : "s"}</span></h2>
              <div className="ios-group">
                {g.bills.map((b) => <Row key={b.id} b={b} month={month} open={open === b.id} toggle={() => setOpen(open === b.id ? null : b.id)} onEdit={() => setEditing(b)} onChange={load} />)}
              </div>
            </section>
          ))}
        {d.stopped > 0 && <p className="muted small">{d.stopped} bill{d.stopped === 1 ? " is" : "s are"} no longer tracked.</p>}
      </>}

      {editing && d && <EditBill bill={editing === "new" ? null : editing} d={d} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}

function Tile({ cls, label, n, amount, extra, on, onClick }: { cls: string; label: string; n: number; amount: number; extra?: string; on: boolean; onClick: () => void }) {
  return <button className={`bl-tile ${cls}`} aria-pressed={on} onClick={onClick}><span><i aria-hidden="true" />{label}</span><b>{n}</b><small>{gbp(amount) || "£0.00"}{extra ? ` · ${extra}` : ""}</small></button>;
}

function Row({ b, month, open, toggle, onEdit, onChange }: { b: Bill; month: string; open: boolean; toggle: () => void; onEdit: () => void; onChange: () => void }) {
  const look = LOOK[b.status];
  const [amount, setAmount] = useState(b.amount != null ? String(b.amount) : "");
  const [note, setNote] = useState(b.note);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const [login, setLogin] = useState<{ login: string; password: string } | null>(null);
  const [showPw, setShowPw] = useState(false);
  useEffect(() => { setAmount(b.amount != null ? String(b.amount) : ""); setNote(b.note); }, [b.amount, b.note]);
  async function mark(status: Status) {
    setBusy(true); setErr("");
    try { await api(`/api/bills/${b.id}/status`, { method: "PUT", body: { m: month, status, amount: amount.trim() || null, note } }); onChange(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function reveal() {
    if (login) { setLogin(null); setShowPw(false); return; }
    try { setLogin(await api(`/api/bills/${b.id}/login`)); } catch (e) { setErr((e as Error).message); }
  }
  const copy = (v: string) => navigator.clipboard?.writeText(v).catch(() => {});
  const when = b.status === "paid" ? (b.paid_on ? `Paid ${day(b.paid_on)}` : "Paid") : b.overdue ? `Overdue · was due ${day(b.due_on)}` : `Due ${day(b.due_on)}${b.first_due ? "" : " (end of month)"}`;
  return (
    <div className={`bl-row ${look.cls}${open ? " open" : ""}`}>
      <button className="bl-sum" onClick={toggle} aria-expanded={open}>
        <span className="bl-bar" aria-hidden="true" />
        <span className="grow bl-main">
          <b>{b.service}</b>
          <span className="muted small">{[b.supplier, b.account_ref && `Acct ${b.account_ref}`, b.payer && `${b.payer} pays`].filter(Boolean).join(" · ") || "Add the supplier"}</span>
          <span className={`small bl-when${b.overdue ? " late" : ""}`}>{when}</span>
        </span>
        <span className="bl-side">
          <b>{gbp(b.amount) || <span className="muted small">No amount</span>}</b>
          <span className={`bl-pill ${look.cls}`}>{look.label}</span>
        </span>
      </button>
      {open && (
        <div className="bl-more">
          <div className="bl-marks" role="group" aria-label={`Mark ${b.service}`}>
            {(["paid", "unpaid", "problem"] as Status[]).map((s) => (
              <button key={s} className={LOOK[s].cls} aria-pressed={b.status === s} disabled={busy} onClick={() => mark(s)}>
                <i aria-hidden="true" />{s === "paid" ? "Paid" : s === "unpaid" ? "Not paid" : "Problem / declined"}
              </button>
            ))}
          </div>
          <div className="bl-fields">
            <label className="field"><span className="label">Amount this month</span><input inputMode="decimal" value={amount} placeholder={b.usual != null ? String(b.usual) : "e.g. 85.40"} onChange={(e) => setAmount(e.target.value)} /></label>
            <label className="field grow"><span className="label">Note</span><input value={note} maxLength={500} placeholder={b.status === "problem" ? "What happened? e.g. direct debit declined" : "Optional"} onChange={(e) => setNote(e.target.value)} /></label>
            <button className="btn small" disabled={busy || (amount === (b.amount != null ? String(b.amount) : "") && note === b.note)} onClick={() => mark(b.status)}>Save</button>
          </div>
          {b.updated_by && <p className="muted small">Last updated by {b.updated_by}.</p>}
          {err && <p className="callout small">{err}</p>}
          <div className="bl-tools">
            {b.has_login && <button className="ios-btn" onClick={reveal}>{login ? "Hide login" : "🔑 Show login"}</button>}
            <button className="ios-btn" onClick={onEdit}>Edit bill</button>
            <span className="muted small">{OFTEN[b.frequency] ?? b.frequency}{b.from_onboarding ? " · from onboarding" : ""}</span>
          </div>
          {login && (
            <div className="bl-login">
              <div><span className="muted small">Email or username</span><b>{login.login || "Not saved"}</b>{login.login && <button className="ap-link small" onClick={() => copy(login.login)}>Copy</button>}</div>
              <div><span className="muted small">Password</span><b>{login.password ? (showPw ? login.password : "••••••••") : "Not saved"}</b>
                {login.password && <><button className="ap-link small" onClick={() => setShowPw(!showPw)}>{showPw ? "Hide" : "Show"}</button><button className="ap-link small" onClick={() => copy(login.password)}>Copy</button></>}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function EditBill({ bill, d, onClose, onSaved }: { bill: Bill | null; d: Resp; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    property_id: bill?.property_id ?? (d.properties[0]?.id ?? ""), place: bill?.place ?? "", service: bill?.service ?? "Electricity", supplier: bill?.supplier ?? "",
    account_ref: bill?.account_ref ?? "", payer: bill?.payer ?? "Host", frequency: bill?.frequency ?? "monthly", amount: bill?.usual != null ? String(bill.usual) : "",
    first_due: bill?.first_due ?? "", login: "", password: "",
  });
  const [changeLogin, setChangeLogin] = useState(!bill);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  async function save() {
    setBusy(true); setErr("");
    const body: Record<string, unknown> = { ...f };
    if (!changeLogin) { delete body.login; delete body.password; }
    try {
      if (bill) await api(`/api/bills/${bill.id}`, { method: "PATCH", body }); else await api("/api/bills", { body });
      onSaved();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function stop() {
    if (!bill || !confirm(`Stop tracking ${bill.service} at ${bill.place}? Its history is kept.`)) return;
    try { await api(`/api/bills/${bill.id}`, { method: "PATCH", body: { active: false } }); onSaved(); } catch (e) { setErr((e as Error).message); }
  }
  const services = d.services.includes(f.service) ? d.services : [f.service, ...d.services];
  return (
    <Sheet title={bill ? `${bill.service} · ${bill.place}` : "Add a bill"} sub={bill?.from_onboarding ? "Supplier, account, who pays and login update from onboarding." : undefined} onClose={onClose}>
      <div className="bl-form">
        {!bill && (d.properties.length
          ? <label className="field"><span className="label">Property</span><select value={f.property_id} onChange={set("property_id")}>{d.properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          : <label className="field"><span className="label">Property</span><input value={f.place} onChange={set("place")} placeholder="14 Harbour Street" /></label>)}
        <label className="field"><span className="label">Bill</span><select value={f.service} onChange={set("service")}>{services.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="field"><span className="label">Supplier</span><input value={f.supplier} onChange={set("supplier")} placeholder="Octopus Energy" /></label>
        <label className="field"><span className="label">Account number</span><input value={f.account_ref} onChange={set("account_ref")} /></label>
        <label className="field"><span className="label">Who pays</span><select value={f.payer} onChange={set("payer")}>{(PAYERS.includes(f.payer) || !f.payer ? PAYERS : [f.payer, ...PAYERS]).map((p) => <option key={p}>{p}</option>)}</select></label>
        <label className="field"><span className="label">How often</span><select value={f.frequency} onChange={set("frequency")}>{d.frequencies.map((x) => <option key={x} value={x}>{OFTEN[x] ?? x}</option>)}</select></label>
        <label className="field"><span className="label">Usual amount (£)</span><input inputMode="decimal" value={f.amount} onChange={set("amount")} placeholder="85.40" /></label>
        <label className="field"><span className="label">{f.frequency === "monthly" ? "Next due date (sets the day each month)" : "Next due date"}</span><input type="date" value={f.first_due} onChange={set("first_due")} /></label>
        {changeLogin ? <>
          <label className="field"><span className="label">Online login email or username</span><input value={f.login} onChange={set("login")} autoComplete="off" /></label>
          <label className="field"><span className="label">Online login password</span><input type="password" value={f.password} onChange={set("password")} autoComplete="new-password" data-1p-ignore data-lpignore="true" /></label>
          <p className="muted small">Kept encrypted. Only admins can see it.{bill ? " Leave both empty to remove the saved login." : ""}</p>
        </> : <button className="ap-link" onClick={() => setChangeLogin(true)}>{bill?.has_login ? "Change the saved login" : "Add the online login"}</button>}
        {err && <p className="callout small">{err}</p>}
        <div className="row" style={{ gap: 8, justifyContent: "space-between" }}>
          {bill ? <button className="ap-link" style={{ color: "#9b2c2c" }} onClick={stop}>Stop tracking</button> : <span />}
          <button className="btn primary" disabled={busy} onClick={save}>{busy ? "Saving…" : bill ? "Save" : "Add bill"}</button>
        </div>
      </div>
    </Sheet>
  );
}
