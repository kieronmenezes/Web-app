"use client";
import { confirmBox } from "@/lib/dialog";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";
import { Sheet } from "../onboarding/kit";
import BrandLogo from "@/components/BrandLogo";

type Status = "paid" | "unpaid" | "problem";
type Bill = {
  id: string; property_id: string | null; place: string; service: string; supplier: string; account_ref: string; payer: string;
  frequency: string; usual: number | null; first_due: string | null; from_onboarding: boolean; has_login: boolean;
  due_on: string; status: Status; overdue: boolean; amount: number | null; note: string; paid_on: string | null; updated_by: string; bank_account: string;
};
type BankAcc = { uid: string; label: string; bank: string };
type PaidFrom = Record<string, { label: string; booked_on: string | null; declined: boolean }>;
type Totals = { paid: { n: number; amount: number }; unpaid: { n: number; amount: number }; problem: { n: number; amount: number }; overdue: number; all: number };
type Resp = { month: string; bills: Bill[]; totals: Totals; stopped: number; added: number; properties: { id: string; name: string }[]; services: string[]; frequencies: string[]; bank_accounts: BankAcc[]; paid_from: PaidFrom;
  usual_day?: Record<string, number>; brands?: Record<string, string>; suggestions?: Suggestion[]; changes?: Record<string, Change>; matched_by?: Record<string, string> };
type Change = { id: string; from: number | null; to: number; seen_on: string | null };
type Suggestion = { id: string; payee: string; amount: number | null; day: number; last_on: string | null; seen: number; brand_domain?: string };
type Preset = { place?: string; property_id?: string; supplier?: string; amount?: number | null; first_due?: string };
type Filter = "all" | "unpaid" | "problem" | "paid";
type View = "status" | "property" | "calendar" | "bank";

/** Green: the payment went through. Red: no payment yet. Orange: the payment was declined or sent back. */
const LOOK: Record<Status, { label: string; cls: string }> = {
  paid: { label: "Paid", cls: "bl-paid" }, unpaid: { label: "Not paid", cls: "bl-unpaid" }, problem: { label: "Declined", cls: "bl-problem" },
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
  const [view, setView] = useState<View>("status");
  useEffect(() => { try { const v = localStorage.getItem("bills:view"); if (v === "property" || v === "calendar" || v === "bank") setView(v); } catch { /* ignore */ } }, []);
  const [showPaid, setShowPaid] = useState(false);
  const pickView = (v: View) => { setView(v); try { localStorage.setItem("bills:view", v); } catch { /* ignore */ } };
  const [open, setOpen] = useState<string | null>(params?.get("b") ?? null);
  const [editing, setEditing] = useState<Bill | "new" | null>(null);
  const [preset, setPreset] = useState<Preset | null>(null);
  const load = useCallback(() => api<Resp>(`/api/bills?m=${month}`).then((r) => { setD(r); setErr(""); }).catch((e) => setErr(e.message)), [month]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const f = () => load(); window.addEventListener("bills:reload", f); return () => window.removeEventListener("bills:reload", f); }, [load]);
  const go = (m: string) => router.replace(`/bills?m=${m}`, { scroll: false });

  const places = useMemo(() => [...new Set((d?.bills ?? []).map((b) => b.place))].sort(), [d]);
  const shown = (d?.bills ?? []).filter((b) => (filter === "all" || b.status === filter) && (!place || b.place === place));
  const groups = places.filter((p) => !place || p === place).map((p) => ({ place: p, bills: shown.filter((b) => b.place === p) })).filter((g) => g.bills.length);
  const rank = (b: Bill) => (b.status === "problem" ? 0 : b.overdue ? 1 : b.status === "unpaid" ? 2 : 3);
  const byDue = (a: Bill, b: Bill) => rank(a) - rank(b) || a.due_on.localeCompare(b.due_on);
  const sections = [
    { key: "attention", title: "Needs attention", hint: "Declined or overdue", bills: shown.filter((b) => b.status === "problem" || b.overdue) },
    { key: "topay", title: "To pay", hint: "Not paid yet", bills: shown.filter((b) => b.status === "unpaid" && !b.overdue) },
    { key: "paid", title: "Paid", hint: "Done for the month", bills: shown.filter((b) => b.status === "paid") },
  ].map((x) => ({ ...x, bills: [...x.bills].sort(byDue) })).filter((x) => x.bills.length);
  const rowProps = (b: Bill, withPlace: boolean) => ({ b, month, withPlace, accounts: d?.bank_accounts ?? [], paidFrom: d?.paid_from?.[b.id], brand: d?.brands?.[b.id], change: d?.changes?.[b.id], how: d?.matched_by?.[b.id], open: open === b.id,
    toggle: () => setOpen(open === b.id ? null : b.id), onEdit: () => setEditing(b), onChange: load });

  return (
    <div className="col" style={{ gap: 16 }}>
      <header className="bl-head">
        <div className="grow"><h1>Bills</h1><p className="muted">Every property&apos;s bills, month by month. Green means paid, red means not paid yet and orange means a payment was declined.</p></div>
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
          <Tile cls="bl-problem" label="Declined" n={d.totals.problem.n} amount={d.totals.problem.amount} on={filter === "problem"} onClick={() => setFilter(filter === "problem" ? "all" : "problem")} />
          <div className="bl-tile bl-total"><span>This month</span><b>{gbp(d.totals.all) || "£0.00"}</b><small>{d.bills.length} bill{d.bills.length === 1 ? "" : "s"}</small></div>
        </div>

        <Progress t={d.totals} />

        <BankCard bills={d.bills} />

        {d.bills.length > 0 && <div className="bl-filters">
          <div className="ib-filters" role="group" aria-label="Show">
            {([["all", "All"], ["unpaid", "Not paid"], ["problem", "Declined"], ["paid", "Paid"]] as [Filter, string][]).map(([k, l]) =>
              <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}
          </div>
          <div className="ib-filters bl-view" role="group" aria-label="Group by">
            <button aria-pressed={view === "status"} onClick={() => pickView("status")}>By status</button>
            <button aria-pressed={view === "property"} onClick={() => pickView("property")}>By property</button>
            <button aria-pressed={view === "calendar"} onClick={() => pickView("calendar")}>Calendar</button>
            {d.bank_accounts.length > 0 && <button aria-pressed={view === "bank"} onClick={() => pickView("bank")}>Bank</button>}
          </div>
          {places.length > 1 && view !== "calendar" && view !== "bank" && <select aria-label="Property" value={place} onChange={(e) => setPlace(e.target.value)}>
            <option value="">All properties</option>{places.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>}
        </div>}

        {d.bills.length === 0 ? (
          <section className="ios-card bl-empty">
            <b>No bills for {monthName(month)} yet</b>
            <p className="muted">Bill providers you collect in <Link href="/onboarding">Property Onboarding</Link> appear here automatically. You can also add a bill yourself.</p>
            <button className="btn primary small" onClick={() => setEditing("new")}>+ Add a bill</button>
          </section>
        ) : shown.length === 0 ? <p className="muted">Nothing matches. <button className="ap-link" onClick={() => { setFilter("all"); setPlace(""); }}>Show all</button></p>
          : view === "bank" && d.bank_accounts.length > 0 ? <BankView month={month} bills={d.bills} brands={d.brands ?? {}} onChange={load} />
          : view === "calendar" ? <Calendar d={d} month={month} bills={(d.bills ?? []).filter((b) => filter === "all" || b.status === filter)} places={places} rowProps={rowProps}
              onAdd={(p) => { setPreset(p); setEditing("new"); }} onChange={load} />
          : view === "status" ? sections.map((x) => {
            const folded = x.key === "paid" && filter !== "paid" && !showPaid && sections.length > 1;
            return (
              <section key={x.key} className={`bl-group bl-sec-${x.key}`}>
                <h2>{x.title}<span className="muted small"> · {x.bills.length} · {gbp(x.bills.reduce((n, b) => n + (b.amount ?? 0), 0)) || "£0.00"}</span>
                  {x.key === "paid" && filter !== "paid" && sections.length > 1 && <button className="ap-link small bl-fold" onClick={() => setShowPaid(!showPaid)}>{showPaid ? "Hide" : "Show"}</button>}</h2>
                {folded ? <button className="bl-folded" onClick={() => setShowPaid(true)}><span className="bl-dots" aria-hidden="true">{x.bills.slice(0, 12).map((b) => <i key={b.id} />)}</span>
                  <span>{x.bills.length} bill{x.bills.length === 1 ? "" : "s"} paid. Tap to show</span></button>
                  : <div className="ios-group">{x.bills.map((b) => <Row key={b.id} {...rowProps(b, places.length > 1)} />)}</div>}
              </section>
            );
          })
          : groups.map((g) => (
            <section key={g.place} className="bl-group">
              <h2>{g.place}<span className="muted small"> · {g.bills.length} bill{g.bills.length === 1 ? "" : "s"}</span></h2>
              <div className="ios-group">
                {[...g.bills].sort(byDue).map((b) => <Row key={b.id} {...rowProps(b, false)} />)}
              </div>
            </section>
          ))}
        {d.stopped > 0 && <p className="muted small">{d.stopped} bill{d.stopped === 1 ? " is" : "s are"} no longer tracked.</p>}
      </>}

      {editing && d && <EditBill bill={editing === "new" ? null : editing} preset={editing === "new" ? preset : null} d={d} onClose={() => { setEditing(null); setPreset(null); }} onSaved={() => { setEditing(null); setPreset(null); load(); }} />}
    </div>
  );
}

/** One bar showing how much of the month is green, orange and red. */
function Progress({ t }: { t: Totals }) {
  const n = t.paid.n + t.unpaid.n + t.problem.n;
  if (!n) return null;
  const pc = (x: number) => `${(x / n) * 100}%`;
  const done = Math.round((t.paid.n / n) * 100);
  return (
    <div className="bl-progress">
      <div className="bl-progress-top"><b>{done}% paid</b><span className="muted small">{t.paid.n} of {n} bill{n === 1 ? "" : "s"}{t.problem.n ? ` · ${t.problem.n} declined` : ""}{t.unpaid.n ? ` · ${t.unpaid.n} to pay` : ""}</span></div>
      <div className="bl-track" role="img" aria-label={`${t.paid.n} paid, ${t.problem.n} declined, ${t.unpaid.n} not paid`}>
        {t.paid.n > 0 && <span className="bl-paid" style={{ width: pc(t.paid.n) }} />}
        {t.problem.n > 0 && <span className="bl-problem" style={{ width: pc(t.problem.n) }} />}
        {t.unpaid.n > 0 && <span className="bl-unpaid" style={{ width: pc(t.unpaid.n) }} />}
      </div>
    </div>
  );
}

/* ---------- calendar: one listing at a time ---------- */

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Where a bill sits: the day it was paid, else the day its payment usually leaves the bank, else its due date. */
function calDay(b: Bill, month: string, usual?: number) {
  if (b.status === "paid" && b.paid_on?.startsWith(month)) return Number(b.paid_on.slice(8, 10));
  const [y, m] = month.split("-").map(Number);
  if (usual) return Math.min(usual, new Date(Date.UTC(y, m, 0)).getUTCDate());
  return Number(b.due_on.slice(8, 10));
}

function Calendar({ d, month, bills, places, rowProps, onAdd, onChange }: {
  d: Resp; month: string; bills: Bill[]; places: string[]; rowProps: (b: Bill, withPlace: boolean) => React.ComponentProps<typeof Row>;
  onAdd: (p: Preset) => void; onChange: () => void;
}) {
  const [listing, setListing] = useState("");
  const [picked, setPicked] = useState<number | null>(null);
  const [busy, setBusy] = useState("");
  useEffect(() => { try { const l = localStorage.getItem("bills:listing"); if (l) setListing(l); } catch { /* ignore */ } }, []);
  const here = places.includes(listing) ? listing : places[0] ?? "";
  const choose = (p: string) => { setListing(p); setPicked(null); try { localStorage.setItem("bills:listing", p); } catch { /* ignore */ } };
  useEffect(() => setPicked(null), [month]);

  const mine = bills.filter((b) => b.place === here);
  const [y, m] = month.split("-").map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; // Monday first
  const byDay = new Map<number, Bill[]>();
  for (const b of mine) { const n = calDay(b, month, d.usual_day?.[b.id]); byDay.set(n, [...(byDay.get(n) ?? []), b]); }
  const today = month === thisMonth() ? new Date().getDate() : 0;
  const cells: (number | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const sum = (f: (b: Bill) => boolean) => mine.filter(f).reduce((n, b) => n + (b.amount ?? 0), 0);
  const list = picked ? byDay.get(picked) ?? [] : [];
  const prop = d.properties.find((p) => p.name === here) ?? (mine[0]?.property_id ? { id: mine[0].property_id, name: here } : null);
  const nextDate = (day: number) => { const n = new Date(); const t = new Date(Date.UTC(n.getFullYear(), n.getMonth() + (n.getDate() > day ? 1 : 0), 1));
    const dd = Math.min(day, new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()); return `${t.toISOString().slice(0, 8)}${String(dd).padStart(2, "0")}`; };
  async function dismiss(id: string) {
    setBusy(id);
    try { await api(`/api/bank/suggestions/${id}`, { method: "DELETE" }); onChange(); } finally { setBusy(""); }
  }

  return (
    <div className="col" style={{ gap: 12 }}>
      {places.length > 1 && <div className="bl-listings" role="tablist" aria-label="Listing">
        {places.map((p) => {
          const pb = bills.filter((b) => b.place === p);
          const flag = pb.some((b) => b.status === "problem") ? "bl-problem" : pb.some((b) => b.overdue) ? "bl-unpaid" : pb.length && pb.every((b) => b.status === "paid") ? "bl-paid" : "";
          return <button key={p} role="tab" aria-selected={p === here} onClick={() => choose(p)}>{flag && <i className={flag} aria-hidden="true" />}{p}</button>;
        })}
      </div>}

      <section className="ios-card bl-cal">
        <div className="bl-cal-head">
          <div className="grow"><b>{here || "Your listing"}</b><span className="muted small">{mine.length} bill{mine.length === 1 ? "" : "s"} in {monthName(month)}</span></div>
          <div className="bl-cal-sums small">
            <span className="bl-paid"><i />{gbp(sum((b) => b.status === "paid")) || "£0.00"} paid</span>
            <span className="bl-unpaid"><i />{gbp(sum((b) => b.status === "unpaid")) || "£0.00"} to pay</span>
            {mine.some((b) => b.status === "problem") && <span className="bl-problem"><i />{gbp(sum((b) => b.status === "problem"))} declined</span>}
          </div>
        </div>
        <div className="bl-cal-grid" role="grid">
          {WEEK.map((w) => <div key={w} className="bl-cal-wd" role="columnheader">{w}</div>)}
          {cells.map((n, i) => {
            const items = n ? byDay.get(n) ?? [] : [];
            return n === null ? <div key={i} className="bl-cal-day empty" /> : (
              <button key={i} role="gridcell" className={`bl-cal-day${items.length ? " has" : ""}${n === today ? " today" : ""}${picked === n ? " on" : ""}`}
                onClick={() => setPicked(items.length ? (picked === n ? null : n) : null)} aria-label={`${n} ${monthName(month)}: ${items.length ? items.map((b) => `${b.supplier || b.service} ${LOOK[b.status].label}`).join(", ") : "no bills"}`}>
                <span className="bl-cal-n">{n}</span>
                {items.slice(0, 2).map((b) => (
                  <span key={b.id} className={`bl-cal-bill ${LOOK[b.status].cls}${b.overdue ? " late" : ""}`}>
                    <BrandLogo className="bl-cal-logo" name={b.supplier || b.service} domain={d.brands?.[b.id]} size={34} />
                    <small>{b.amount != null ? `£${Math.round(b.amount)}` : "—"}</small>
                  </span>
                ))}
                {items.length > 2 && <small className="bl-cal-more">+{items.length - 2}</small>}
              </button>
            );
          })}
        </div>
        <div className="bl-cal-key small muted"><span className="bl-paid"><i />Paid</span><span className="bl-unpaid"><i />Not paid</span><span className="bl-problem"><i />Declined</span>
          {Object.keys(d.usual_day ?? {}).length > 0 && <span>Dates follow when each payment usually leaves your bank.</span>}</div>
      </section>

      {picked !== null && list.length > 0 && <section className="bl-group">
        <h2>{picked} {monthName(month)}<button className="ap-link small bl-fold" onClick={() => setPicked(null)}>Close</button></h2>
        <div className="ios-group">{list.map((b) => <Row key={b.id} {...rowProps(b, false)} />)}</div>
      </section>}
      {mine.length === 0 && <p className="muted">No bills for {here} in {monthName(month)}.</p>}

      {(d.suggestions?.length ?? 0) > 0 && <section className="ios-card bl-sugg">
        <b>Direct debits not in Bills yet</b>
        <p className="muted small">These come out of your bank regularly but aren&apos;t tracked. Add the ones that belong to {here || "this listing"}.</p>
        {d.suggestions!.map((x) => (
          <div key={x.id} className="bl-sugg-row">
            <BrandLogo name={x.payee} domain={x.brand_domain} size={34} />
            <span className="grow"><b>{x.payee}</b><span className="muted small">{[x.amount != null && gbp(x.amount), `around the ${ordinal(x.day)}`, x.last_on && `last ${day(x.last_on)}`].filter(Boolean).join(" · ")}</span></span>
            <button className="btn small primary" onClick={() => onAdd({ place: here, property_id: prop?.id ?? undefined, supplier: x.payee, amount: x.amount, first_due: nextDate(x.day) })}>Add</button>
            <button className="ap-link small" disabled={busy === x.id} onClick={() => dismiss(x.id)}>Not a bill</button>
          </div>
        ))}
      </section>}
    </div>
  );
}
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

function Tile({ cls, label, n, amount, extra, on, onClick }: { cls: string; label: string; n: number; amount: number; extra?: string; on: boolean; onClick: () => void }) {
  return <button className={`bl-tile ${cls}`} aria-pressed={on} onClick={onClick}><span><i aria-hidden="true" />{label}</span><b>{n}</b><small>{gbp(amount) || "£0.00"}{extra ? ` · ${extra}` : ""}</small></button>;
}

function Row({ b, month, withPlace, accounts, paidFrom, brand, change, how, open, toggle, onEdit, onChange }: { b: Bill; month: string; withPlace: boolean; accounts: BankAcc[];
  paidFrom?: PaidFrom[string]; brand?: string; change?: Change; how?: string; open: boolean; toggle: () => void; onEdit: () => void; onChange: () => void }) {
  const look = LOOK[b.status];
  const set = accounts.find((a) => a.uid === b.bank_account);
  const from = paidFrom ? `${paidFrom.declined ? "Declined on" : "Paid from"} ${paidFrom.label}` : set ? `Paid from ${set.label}` : b.bank_account ? "Paid from an account no longer connected" : accounts.length ? "Any connected account" : "";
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
  async function undo() {
    if (!change) return;
    setBusy(true); setErr("");
    try { await api(`/api/bills/${b.id}`, { method: "PATCH", body: { undoChange: change.id } }); onChange(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const HOW: Record<string, string> = { payee: "paid to the same payee as before", amount: "found as the rent payment from its amount and date", ai: "picked by TrustiHost AI from the payee and reference", host: "matched by you in the Bank view" };
  const when = b.status === "paid" ? (b.paid_on ? `Paid ${day(b.paid_on)}` : "Paid") : b.overdue ? `Overdue · was due ${day(b.due_on)}` : `Due ${day(b.due_on)}${b.first_due ? "" : " (end of month)"}`;
  return (
    <div className={`bl-row ${look.cls}${open ? " open" : ""}`}>
      <button className="bl-sum" onClick={toggle} aria-expanded={open}>
        <span className="bl-bar" aria-hidden="true" />
        <BrandLogo name={b.supplier || b.service} domain={brand} size={36} />
        <span className="grow bl-main">
          <b>{b.service}{withPlace && <span className="muted bl-place"> · {b.place}</span>}</b>
          <span className="muted small bl-ellip">{[b.supplier || "Add the supplier", b.account_ref && `Acct ${b.account_ref}`].filter(Boolean).join(" · ")}</span>
          <span className="small bl-meta"><span className={`bl-when${b.overdue ? " late" : ""}`}>{when}</span>
            {from && <span className={`bl-acct${paidFrom ? " on" : ""}`}>🏦 {from}</span>}
            {change && <span className={`bl-acct bl-chg${change.from != null && change.to < change.from ? " down" : ""}`}>{change.from == null ? "New amount" : change.to > change.from ? "↑ Went up" : "↓ Went down"} {gbp(change.to)}</span>}</span>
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
                <i aria-hidden="true" />{s === "paid" ? "Paid" : s === "unpaid" ? "Not paid" : "Declined"}
              </button>
            ))}
          </div>
          <div className="bl-fields">
            <label className="field"><span className="label">Amount this month</span><input inputMode="decimal" value={amount} placeholder={b.usual != null ? String(b.usual) : "e.g. 85.40"} onChange={(e) => setAmount(e.target.value)} /></label>
            <label className="field grow"><span className="label">Note</span><input value={note} maxLength={500} placeholder={b.status === "problem" ? "What happened? e.g. card declined, direct debit returned" : "Optional"} onChange={(e) => setNote(e.target.value)} /></label>
            <button className="btn small" disabled={busy || (amount === (b.amount != null ? String(b.amount) : "") && note === b.note)} onClick={() => mark(b.status)}>Save</button>
          </div>
          {b.payer && <p className="muted small">{b.payer} pays this bill.</p>}
          {change && <p className="bl-chgnote small">
            {change.from == null ? <>Usual amount set to <b>{gbp(change.to)}</b></> : <>Usual amount changed from {gbp(change.from)} to <b>{gbp(change.to)}</b></>}, because your last two bank payments{change.seen_on ? ` (latest ${day(change.seen_on)})` : ""} were the new amount.{" "}
            <button className="linkish" disabled={busy} onClick={undo}>Undo</button></p>}
          {b.updated_by === "Bank" ? <p className="muted small">🏦 Marked automatically from your bank{paidFrom ? ` (${paidFrom.label}${paidFrom.booked_on ? `, ${day(paidFrom.booked_on)}` : ""})` : ""}{how && HOW[how] ? `: ${HOW[how]}` : ""}.{how === "ai" && b.note ? ` ${b.note.replace(/^Matched by TrustiHost AI to .*? on \d{4}-\d{2}-\d{2}\.\s*/, "")}` : ""}</p>
            : b.updated_by && <p className="muted small">Last updated by {b.updated_by}.</p>}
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

function EditBill({ bill, preset, d, onClose, onSaved }: { bill: Bill | null; preset?: Preset | null; d: Resp; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    property_id: bill?.property_id ?? preset?.property_id ?? (d.properties[0]?.id ?? ""), place: bill?.place ?? preset?.place ?? "", service: bill?.service ?? (preset ? "Other" : "Electricity"),
    supplier: bill?.supplier ?? preset?.supplier ?? "", account_ref: bill?.account_ref ?? "", payer: bill?.payer ?? "Host", frequency: bill?.frequency ?? "monthly",
    amount: bill?.usual != null ? String(bill.usual) : preset?.amount != null ? String(preset.amount) : "",
    first_due: bill?.first_due ?? preset?.first_due ?? "", login: "", password: "", bank_account: bill?.bank_account ?? "",
  });
  const [changeLogin, setChangeLogin] = useState(!bill);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  async function save() {
    setBusy(true); setErr("");
    const body: Record<string, unknown> = { ...f, service: f.service.trim() || "Other" };
    if (!changeLogin) { delete body.login; delete body.password; }
    try {
      if (bill) await api(`/api/bills/${bill.id}`, { method: "PATCH", body }); else await api("/api/bills", { body });
      onSaved();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function stop() {
    if (!bill || !(await confirmBox(`Stop tracking ${bill.service} at ${bill.place}? Its history is kept.`))) return;
    try { await api(`/api/bills/${bill.id}`, { method: "PATCH", body: { active: false } }); onSaved(); } catch (e) { setErr((e as Error).message); }
  }
  const services = d.services.includes(f.service) ? d.services : [f.service, ...d.services];
  return (
    <Sheet title={bill ? `${bill.service} · ${bill.place}` : "Add a bill"} sub={bill?.from_onboarding ? "Supplier, account, who pays and login update from onboarding." : undefined} onClose={onClose}>
      <div className="bl-form">
        {d.properties.length
          ? <label className="field"><span className="label">Listing</span><select value={f.property_id} onChange={set("property_id")}>
              {bill && !bill.property_id && <option value="">{bill.place}</option>}
              {d.properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>{bill && <span className="muted small">Put it on the wrong listing? Pick the right one here. Onboarding won&apos;t move it back.</span>}</label>
          : <label className="field"><span className="label">Listing</span><input value={f.place} onChange={set("place")} placeholder="14 Harbour Street" /></label>}
        <label className="field"><span className="label">Bill name</span>
          <input list="bl-services" value={f.service === "Other" ? "" : f.service} maxLength={60} onChange={set("service")} placeholder="e.g. Rent, Electricity, Cleaner" />
          <datalist id="bl-services">{services.filter((x) => x !== "Other").map((x) => <option key={x} value={x} />)}</datalist>
          <span className="muted small">Pick one or type your own. Bills named “Rent” are matched to rent payments from your bank.</span></label>
        <label className="field"><span className="label">{/\brent\b/i.test(f.service) ? "Paid to (landlord or agent)" : "Supplier"}</span>
          <div className="bl-sup"><BrandLogo name={f.supplier || f.service || "?"} size={30} /><input value={f.supplier} onChange={set("supplier")} placeholder={/\brent\b/i.test(f.service) ? "e.g. J Smith or Foxtons" : "Octopus Energy"} /></div></label>
        <label className="field"><span className="label">Account number</span><input value={f.account_ref} onChange={set("account_ref")} /></label>
        <label className="field"><span className="label">Who pays</span><select value={f.payer} onChange={set("payer")}>{(PAYERS.includes(f.payer) || !f.payer ? PAYERS : [f.payer, ...PAYERS]).map((p) => <option key={p}>{p}</option>)}</select></label>
        <label className="field"><span className="label">How often</span><select value={f.frequency} onChange={set("frequency")}>{d.frequencies.map((x) => <option key={x} value={x}>{OFTEN[x] ?? x}</option>)}</select></label>
        {d.bank_accounts.length > 0 && <label className="field"><span className="label">Paid from</span>
          <select value={f.bank_account} onChange={set("bank_account")}>
            <option value="">Any connected account</option>
            {d.bank_accounts.map((a) => <option key={a.uid} value={a.uid}>{a.label}</option>)}
            {f.bank_account && !d.bank_accounts.some((a) => a.uid === f.bank_account) && <option value={f.bank_account}>An account no longer connected</option>}
          </select>
          <span className="muted small">Only payments out of this account will mark the bill paid.</span></label>}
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

/* ---------- Open Banking ---------- */

type Conn = { id: string; provider: string; last_read: number; bank: string; status: string; valid_until: string | null; last_sync: string | null; last_error: string;
  accounts: { uid: string; name: string; number: string; currency: string }[]; matched: number;
  recent: { booked_on: string | null; amount: number; counterparty: string; description: string; bill: string | null; state: string }[] };
type BankResp = { ready: boolean; endute: boolean; enable: boolean; setup: { problem: string | null; endute: string | null; redirect: string } | null; connections: Conn[] };
type BankOpt = { name: string; logo: string | null; business: boolean; personal: boolean; beta: boolean };

const ago = (iso: string) => {
  const m = Math.round((Date.now() - +new Date(iso)) / 60000);
  return m < 2 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} hr ago` : `${Math.round(m / 1440)} days ago`;
};
const longDay = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** Link the bank account that pays the bills; payments to a bill's supplier mark it paid. Read-only: no money can move. */
function BankCard({ bills }: { bills: Bill[] }) {
  const params = useSearchParams();
  const router = useRouter();
  const [d, setD] = useState<BankResp | null>(null);
  const [picking, setPicking] = useState<string | null>(null); // "" = new, or the bank to reconnect
  const [busy, setBusy] = useState(""), [err, setErr] = useState(""), [msg, setMsg] = useState("");
  const [showTx, setShowTx] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const load = useCallback(() => api<BankResp>("/api/bank").then(setD).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const back = params?.get("bank"), backMsg = params?.get("bank_msg");
  const banner = back === "connected" ? { ok: true, text: "Bank connected. We'll check your payments every few hours and mark bills paid when we spot them." }
    : back === "error" ? { ok: false, text: backMsg || "The bank wasn't connected. Please try again." } : null;
  const clearBanner = () => { const q = new URLSearchParams(params?.toString()); q.delete("bank"); q.delete("bank_msg"); router.replace(`/bills${q.size ? `?${q}` : ""}`, { scroll: false }); };

  async function check(c: Conn) {
    setBusy(c.id); setErr(""); setMsg("");
    try {
      const r = await api<{ added: number; matched: number; read: number }>(`/api/bank/${c.id}/sync`, { method: "POST" });
      setMsg(`${c.bank}: read ${r.read} payment${r.read === 1 ? "" : "s"}, ${r.added} new for your bills${r.matched ? `, ${r.matched} bill${r.matched === 1 ? "" : "s"} updated` : ""}.`);
      load(); router.refresh();
      window.dispatchEvent(new Event("bills:reload"));
    } catch (e) { setErr((e as Error).message); load(); } finally { setBusy(""); }
  }
  async function linkEndute() {
    setBusy("endute"); setErr(""); setMsg("");
    try {
      const r = await api<{ banks: { added: number; matched: number; read: number; bills: number; error?: string }[] }>("/api/bank/endute", { method: "POST" });
      const read = r.banks.reduce((n, b) => n + b.read, 0), matched = r.banks.reduce((n, b) => n + b.matched, 0), bills = r.banks[0]?.bills ?? 0;
      const failed = r.banks.filter((b) => b.error);
      setMsg(`Linked ${r.banks.length} bank${r.banks.length === 1 ? "" : "s"} from Endute and read ${read} payment${read === 1 ? "" : "s"}. ${matched ? `${matched} bill${matched === 1 ? "" : "s"} updated.` : bills ? "None matched a bill yet. Check each bill's supplier name matches how it shows on your statement." : "Add your bills with their supplier names so payments can be matched."}`);
      if (failed.length) setErr(failed.map((b) => b.error).join(" "));
      load(); window.dispatchEvent(new Event("bills:reload"));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  const connect = () => (d?.endute && !d.enable ? linkEndute() : setPicking(""));
  const hasEndute = !!d?.connections.some((c) => c.provider === "endute");
  async function remove(c: Conn) {
    if (!(await confirmBox(`Disconnect ${c.bank}? We'll stop checking its payments. Bills already marked stay as they are.`))) return;
    setBusy(c.id); setErr("");
    try { await api(`/api/bank/${c.id}`, { method: "DELETE" }); load(); } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }

  if (!d) return null;
  if (!d.ready) {
    if (!d.setup) return null; // not switched on for this site yet
    return (
      <section className="ios-card bk-card">
        <div className="bk-head"><span className="bk-icon" aria-hidden="true">🏦</span><div className="grow"><b>Connect a bank (set-up needed)</b>
          <p className="muted small">Only you, as the site owner, can see this. Use either option.</p></div></div>
        <p className="small"><b>Endute (your own accounts only)</b></p>
        <ol className="bk-steps small">
          <li>Connect your bank in the Endute app, then create an API key in Endute Connect (it starts with <code>edk_</code>).</li>
          <li>In Vercel, add <code>ENDUTE_API_KEY</code> with that key, then redeploy.</li>
        </ol>
        {d.setup.endute && <p className="muted small">Right now: {d.setup.endute}</p>}
        <p className="small"><b>Enable Banking (for every host)</b></p>
        <ol className="bk-steps small">
          <li>In Enable Banking&apos;s control panel, create an application and download its private key (.pem file).</li>
          <li>Add this as an allowed redirect URL: <code>{d.setup.redirect || "<your site>/api/bank/callback"}</code></li>
          <li>In Vercel, add <code>ENABLE_BANKING_APP_ID</code> (the application ID) and <code>ENABLE_BANKING_PRIVATE_KEY</code> (the whole .pem file), then redeploy.</li>
        </ol>
        {d.setup.problem && <p className="muted small">Right now: {d.setup.problem}</p>}
      </section>
    );
  }
  const anyAcc = bills.filter((b) => !b.bank_account);
  if (d.connections.length && !expanded && !banner && !msg && !err) {
    const bad = d.connections.some((c) => c.status === "expired" || c.last_error);
    const last = d.connections.map((c) => c.last_sync).filter(Boolean).sort().pop();
    const accs = d.connections.reduce((n, c) => n + c.accounts.length, 0);
    return (
      <button className="bk-mini" onClick={() => setExpanded(true)}>
        <span className={`bk-dot${bad ? " warn" : ""}`} aria-hidden="true" />
        <span className="grow"><b>{d.connections.length} bank{d.connections.length === 1 ? "" : "s"} · {accs} account{accs === 1 ? "" : "s"}</b>
          <span className="muted small">{bad ? "Needs a look" : last ? `Checked ${ago(last)}` : "Not checked yet"}</span></span>
        <span className="muted small">Accounts &amp; links ›</span>
      </button>
    );
  }
  return (
    <section className="ios-card bk-card">
      {d.connections.length > 0 && <button className="ap-link small bk-collapse" onClick={() => setExpanded(false)}>Hide</button>}
      {banner && <p className={`callout small${banner.ok ? " ok" : ""}`}>{banner.text} <button className="ap-link small" onClick={clearBanner}>OK</button></p>}
      <div className="bk-head">
        <span className="bk-icon" aria-hidden="true">🏦</span>
        <div className="grow"><b>{d.connections.length > 1 ? "Your banks" : d.connections.length ? "Your bank" : "Connect your bank"}</b>
          <p className="muted small">We read payments out of your account and match them to your bills. Paid bills turn green and declined ones orange. See every payment and match any we missed in the Bank view. Read-only: no money can ever be moved.</p></div>
        {d.connections.length === 0 && <button className="btn primary small" disabled={busy === "endute"} onClick={connect}>{busy === "endute" ? "Linking…" : d.endute && !d.enable ? "Connect Endute" : "Connect"}</button>}
      </div>
      {d.connections.map((c) => {
        const expired = c.status === "expired";
        const soon = !expired && c.valid_until && +new Date(c.valid_until) - Date.now() < 7 * 86400_000;
        return (
          <div key={c.id} className={`bk-conn${expired ? " bad" : ""}`}>
            <div className="bk-line">
              <span className={`bk-dot${expired ? " bad" : soon ? " warn" : ""}`} aria-hidden="true" />
              <div className="grow">
                <b>{c.bank}</b>
                <span className="muted small">{c.accounts.map((a) => `${a.name}${a.number ? ` ••${a.number}` : ""}`).join(", ") || "No accounts shared"}</span>
                <span className="small">{expired ? "Access has expired. Reconnect to keep checking payments."
                  : `${c.last_sync ? `Checked ${ago(c.last_sync)} · ${c.last_read} payment${c.last_read === 1 ? "" : "s"} read` : "Not checked yet"}${c.matched ? ` · ${c.matched} payment${c.matched === 1 ? "" : "s"} matched to bills` : ""}`}</span>
                {c.provider === "endute" && <span className="muted small">Through Endute · your own accounts</span>}
                {!expired && c.valid_until && <span className={`small ${soon ? "bk-warn" : "muted"}`}>Access until {longDay(c.valid_until)}{soon ? " (reconnect soon)" : ""}</span>}
                {c.last_error && !expired && <span className="small bk-warn">{c.last_error}</span>}
              </div>
            </div>
            <div className="bl-tools">
              {c.provider === "endute" ? <button className="ios-btn" disabled={busy === c.id} onClick={() => check(c)}>{busy === c.id ? "Checking…" : "Check now"}</button>
                : expired || soon ? <button className="ios-btn" onClick={() => setPicking(c.bank)}>Reconnect</button>
                : <button className="ios-btn" disabled={busy === c.id} onClick={() => check(c)}>{busy === c.id ? "Checking…" : "Check now"}</button>}
              {c.recent.length > 0 && <button className="ios-btn" onClick={() => setShowTx(showTx === c.id ? null : c.id)}>{showTx === c.id ? "Hide payments" : "Bill payments"}</button>}
              <button className="ap-link small" style={{ color: "#9b2c2c" }} disabled={busy === c.id} onClick={() => remove(c)}>Disconnect</button>
            </div>
            <div className="bk-accts">
              {c.accounts.map((a) => {
                const linked = bills.filter((b) => b.bank_account === a.uid);
                return <div key={a.uid} className="bk-acct">
                  <b>{a.name}{a.number ? <span className="muted"> ••{a.number}</span> : null}</b>
                  {linked.length ? <span className="bk-links">{linked.map((b) => <span key={b.id} className={`bk-link ${LOOK[b.status].cls}`}><i aria-hidden="true" />{b.service} · {b.place}</span>)}</span>
                    : <span className="muted small">No bills set to this account. Choose it as “Paid from” on a bill.</span>}
                </div>;
              })}
            </div>
            {showTx === c.id && <ul className="bk-tx">
              {c.recent.map((x, i) => <li key={i}>
                <span className={`bk-state ${x.state === "declined" ? "bl-problem" : x.amount > 0 ? "bl-problem" : "bl-paid"}`} aria-hidden="true" />
                <span className="grow"><b>{x.bill || x.counterparty || "Payment"}</b><span className="muted small">{[x.booked_on && day(x.booked_on), x.counterparty, x.state === "declined" ? "Declined" : x.amount > 0 ? "Sent back" : "Paid"].filter(Boolean).join(" · ")}</span></span>
                <b>{gbp(Math.abs(x.amount))}</b>
              </li>)}
            </ul>}
          </div>
        );
      })}
      {d.connections.length > 0 && anyAcc.length > 0 && <p className="muted small">{anyAcc.length} bill{anyAcc.length === 1 ? " is" : "s are"} set to “Any connected account”: a payment from any of your accounts to that supplier marks {anyAcc.length === 1 ? "it" : "them"} paid. Edit a bill to tie it to one account.</p>}
      {d.connections.length > 0 && d.enable && <button className="ap-link small" onClick={() => setPicking("")}>+ Connect another bank</button>}
      {d.connections.length > 0 && d.endute && !hasEndute && <button className="ap-link small" disabled={busy === "endute"} onClick={linkEndute}>+ Link Endute</button>}
      {hasEndute && <button className="ap-link small" disabled={busy === "endute"} onClick={linkEndute}>{busy === "endute" ? "Refreshing…" : "Refresh banks from Endute"}</button>}
      {msg && <p className="callout small ok">{msg}</p>}
      {err && <p className="callout small">{err}</p>}
      {picking !== null && <PickBank preset={picking} onClose={() => setPicking(null)} />}
    </section>
  );
}

function PickBank({ preset, onClose }: { preset: string; onClose: () => void }) {
  const [banks, setBanks] = useState<BankOpt[] | null>(null);
  const [q, setQ] = useState(preset);
  const [pick, setPick] = useState<BankOpt | null>(null);
  const [type, setType] = useState<"personal" | "business">("business");
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  useEffect(() => {
    api<{ banks: BankOpt[] }>("/api/bank/banks").then((r) => { setBanks(r.banks); const p = r.banks.find((b) => b.name === preset); if (p) setPick(p); }).catch((e) => setErr(e.message));
  }, [preset]);
  useEffect(() => { if (pick) setType(pick.business && !pick.personal ? "business" : !pick.business ? "personal" : type); }, [pick]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = (banks ?? []).filter((b) => b.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 60);
  async function go() {
    if (!pick) return;
    setBusy(true); setErr("");
    try { const r = await api<{ url: string }>("/api/bank/connect", { body: { bank: pick.name, psu_type: type } }); window.location.href = r.url; }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <Sheet title="Connect your bank" sub="You'll sign in on your bank's own app or website. We never see your bank password." onClose={onClose}>
      <div className="bl-form">
        {!pick ? <>
          <label className="field"><span className="label">Find your bank</span><input value={q} autoFocus onChange={(e) => setQ(e.target.value)} placeholder="e.g. Monzo, Barclays, Starling" /></label>
          {!banks ? <p className="muted small">{err || "Loading banks…"}</p> : list.length === 0 ? <p className="muted small">No bank matches “{q}”.</p> : (
            <div className="bk-list">{list.map((b) => <button key={b.name} onClick={() => setPick(b)}>
              {b.logo ? <img src={b.logo} alt="" width={28} height={28} /> : <span className="bk-logo" aria-hidden="true">{b.name[0]}</span>}
              <span className="grow">{b.name}</span>{b.beta && <span className="muted small">beta</span>}</button>)}</div>)}
        </> : <>
          <div className="bk-picked">
            {pick.logo ? <img src={pick.logo} alt="" width={36} height={36} /> : <span className="bk-logo" aria-hidden="true">{pick.name[0]}</span>}
            <b className="grow">{pick.name}</b><button className="ap-link small" onClick={() => setPick(null)}>Change</button>
          </div>
          {pick.business && pick.personal && <div className="ib-filters" role="group" aria-label="Account type">
            <button aria-pressed={type === "business"} onClick={() => setType("business")}>Business account</button>
            <button aria-pressed={type === "personal"} onClick={() => setType("personal")}>Personal account</button>
          </div>}
          <ul className="bk-steps small">
            <li>We can see balances and payments for the accounts you choose. We can&apos;t move money.</li>
            <li>Banks ask you to confirm again every 90 days. We&apos;ll remind you.</li>
            <li>You can disconnect at any time here or in your bank&apos;s app.</li>
          </ul>
          {err && <p className="callout small">{err}</p>}
          <button className="btn primary" disabled={busy} onClick={go}>{busy ? "Opening your bank…" : `Continue to ${pick.name}`}</button>
        </>}
      </div>
    </Sheet>
  );
}

/* ---------- Bank: every payment out this month, what it paid, and why a bill isn't green yet ---------- */

type ActTx = { id: string; booked_on: string | null; amount: number; payee: string; reference: string; account: string; declined: boolean; bill_id: string | null; how: string; dismissed: boolean; suggest: string | null };
type Act = { txs: ActTx[]; waiting: { bill_id: string; amount: number | null; reason: string; suggest: string | null }[]; names: Record<string, string>;
  summary: { out: number; to_bills: number; bills_paid: number; bills_due: number; rent_paid: number; rent_due: number; unmatched: number } };
const HOW_SHORT: Record<string, string> = { name: "Matched by name", payee: "Same payee as before", amount: "Matched by amount", ai: "Matched by TrustiHost AI", host: "Matched by you" };

function BankView({ month, bills, brands, onChange }: { month: string; bills: Bill[]; brands: Record<string, string>; onChange: () => void }) {
  const [d, setD] = useState<Act | null>(null);
  const [err, setErr] = useState(""), [busy, setBusy] = useState("");
  const [show, setShow] = useState<"todo" | "matched" | "all">("todo");
  const load = useCallback(() => api<Act>(`/api/bank/activity?m=${month}`).then((r) => { setD(r); setErr(""); }).catch((e) => setErr(e.message)), [month]);
  useEffect(() => { load(); }, [load]);
  const byId = useMemo(() => new Map(bills.map((b) => [b.id, b])), [bills]);
  async function act(body: Record<string, unknown>, key: string) {
    setBusy(key); setErr("");
    try { await api("/api/bank/activity", { body }); await load(); onChange(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  if (err && !d) return <p className="callout">{err}</p>;
  if (!d) return <p className="muted">Loading payments…</p>;
  const s = d.summary;
  const todo = d.txs.filter((x) => !x.bill_id && !x.dismissed && !x.declined);
  const list = show === "todo" ? todo : show === "matched" ? d.txs.filter((x) => x.bill_id) : d.txs;
  const label = (id: string) => { const b = byId.get(id); return b ? `${b.service}${b.supplier ? ` · ${b.supplier}` : ""}${b.place ? ` (${b.place})` : ""}` : d.names[id] ?? "A bill"; };
  const pickable = bills.filter((b) => b.status !== "paid");
  return (
    <div className="col bv" style={{ gap: 16 }}>
      {err && <p className="callout">{err}</p>}
      <div className="bv-sum">
        <div><span>Money out</span><b>{gbp(s.out) || "£0.00"}</b><small>{d.txs.length} payment{d.txs.length === 1 ? "" : "s"} this month</small></div>
        <div className="ok"><span>Paid bills</span><b>{gbp(s.to_bills) || "£0.00"}</b><small>{s.bills_paid} of {s.bills_due} bill{s.bills_due === 1 ? "" : "s"} green</small></div>
        {s.rent_due > 0 && <div className={s.rent_paid === s.rent_due ? "ok" : "warn"}><span>Rent</span><b>{s.rent_paid} of {s.rent_due}</b><small>{s.rent_paid === s.rent_due ? "All landlords paid" : `${s.rent_due - s.rent_paid} not matched yet`}</small></div>}
        <div className={s.unmatched ? "warn" : ""}><span>To check</span><b>{s.unmatched}</b><small>payment{s.unmatched === 1 ? "" : "s"} not matched</small></div>
      </div>

      {d.waiting.length > 0 && <section className="bl-group">
        <h2>Still waiting<span className="muted small"> · {d.waiting.length} bill{d.waiting.length === 1 ? "" : "s"} not green yet</span></h2>
        <div className="ios-group">
          {d.waiting.map((w) => {
            const b = byId.get(w.bill_id);
            const tx = w.suggest ? d.txs.find((x) => x.id === w.suggest) : null;
            return (
              <div key={w.bill_id} className="bv-wait">
                <BrandLogo name={b?.supplier || b?.service || label(w.bill_id)} domain={brands[w.bill_id]} size={36} />
                <div className="grow">
                  <b>{label(w.bill_id)}{w.amount != null && <span className="muted"> · {gbp(w.amount)}</span>}</b>
                  <p className="small">{w.reason}</p>
                </div>
                {tx && <button className="btn primary small" disabled={!!busy} onClick={() => act({ action: "link", tx: tx.id, bill: w.bill_id }, w.bill_id)}>{busy === w.bill_id ? "…" : "Yes, that's it"}</button>}
              </div>
            );
          })}
        </div>
      </section>}

      <section className="bl-group">
        <h2>Payments out<span className="muted small"> · {monthName(month)}</span></h2>
        <div className="ib-filters" role="group" aria-label="Show">
          <button aria-pressed={show === "todo"} onClick={() => setShow("todo")}>To check ({todo.length})</button>
          <button aria-pressed={show === "matched"} onClick={() => setShow("matched")}>Matched</button>
          <button aria-pressed={show === "all"} onClick={() => setShow("all")}>All</button>
        </div>
        {list.length === 0 ? <p className="muted small">{show === "todo" ? "Nothing to check. Every payment out is matched or marked as not a bill." : "No payments here yet."}</p>
          : <div className="ios-group">{list.map((x) => (
            <div key={x.id} className={`bv-tx${x.bill_id ? " on" : ""}${x.declined ? " bad" : ""}${x.dismissed ? " off" : ""}`}>
              <span className="bv-date">{x.booked_on ? day(x.booked_on) : ""}</span>
              <div className="grow bv-main">
                <b>{x.payee || "Payment"}</b>
                <span className="muted small bl-ellip">{[x.reference, x.account].filter(Boolean).join(" · ")}</span>
                {x.bill_id ? <span className="small bv-tag ok">✓ {label(x.bill_id)} · {HOW_SHORT[x.how] ?? "Matched"}</span>
                  : x.declined ? <span className="small bv-tag bad">Declined by the bank</span>
                  : x.dismissed ? <span className="small muted">Not a bill</span>
                  : x.suggest ? <span className="small bv-tag maybe">Could be {label(x.suggest)}</span> : null}
              </div>
              <span className="bv-amt">{gbp(x.amount)}</span>
              <div className="bv-acts">
                {x.bill_id ? <button className="ap-link small" disabled={!!busy} onClick={() => act({ action: "unlink", tx: x.id }, x.id)}>Not this bill</button>
                  : x.dismissed ? <button className="ap-link small" disabled={!!busy} onClick={() => act({ action: "dismiss", tx: x.id, on: false }, x.id)}>Undo</button>
                  : !x.declined && <>
                    {x.suggest && <button className="btn primary small" disabled={!!busy} onClick={() => act({ action: "link", tx: x.id, bill: x.suggest }, x.id)}>{busy === x.id ? "…" : "Match"}</button>}
                    <select aria-label="Match to a bill" value="" disabled={!!busy} onChange={(e) => e.target.value && act({ action: "link", tx: x.id, bill: e.target.value }, x.id)}>
                      <option value="">{x.suggest ? "Another bill…" : "Match to a bill…"}</option>
                      {pickable.map((b) => <option key={b.id} value={b.id}>{label(b.id)}</option>)}
                    </select>
                    <button className="ap-link small" disabled={!!busy} onClick={() => act({ action: "dismiss", tx: x.id, on: true }, x.id)}>Not a bill</button>
                  </>}
              </div>
            </div>
          ))}</div>}
        <p className="muted small">We keep payments out of your connected accounts for 60 days so you can match them here. Read-only: no money can ever be moved. When you match a payment, we remember who it went to and match the next one automatically.</p>
      </section>
    </div>
  );
}
