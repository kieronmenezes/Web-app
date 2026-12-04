"use client";
import { useState } from "react";
import { api } from "./client";
import { instalments, planTotal } from "@/lib/instalments";

export const CURRENCIES: [string, string][] = [["GBP", "£"], ["EUR", "€"], ["USD", "$"]];
export const money = (total: string | number | null, currency: string | null) =>
  total === null || total === "" ? "" : `${CURRENCIES.find((c) => c[0] === currency)?.[1] ?? ""}${Number(total).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${currency && !CURRENCIES.some((c) => c[0] === currency) ? ` ${currency}` : ""}`;

/** Amount paid + currency, side by side. Used when adding and editing direct bookings. */
export function PaidField({ id, total, currency, onChange }: { id: string; total: string; currency: string; onChange: (v: { total: string; currency: string }) => void }) {
  return (
    <div className="field"><label htmlFor={id}>Amount paid <span className="muted">(optional)</span></label>
      <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
        <select aria-label="Currency" value={currency} onChange={(e) => onChange({ total, currency: e.target.value })} style={{ flex: "0 0 108px" }}>
          {CURRENCIES.map(([c, s]) => <option key={c} value={c}>{s} {c}</option>)}
        </select>
        <input id={id} type="text" inputMode="decimal" placeholder="e.g. 450.00" value={total} onChange={(e) => onChange({ total: e.target.value, currency })} style={{ flex: 1, minWidth: 0 }} />
      </div>
      <span className="muted small">The total the guest paid for the stay.</span>
    </div>
  );
}

export type Pay = { payment: "once" | "monthly"; total: string; monthly: string; currency: string };
const pence = (v: string) => { const n = Number(v.replace(/[£€$,\s]/g, "")); return v.trim() && Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null; };
const dm = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** How the guest pays: one amount for the stay, or monthly rent (paid on check-in and the same day each month). */
export function PaymentFields({ id, v, onChange, checkIn, checkOut }: { id: string; v: Pay; onChange: (v: Pay) => void; checkIn: string; checkOut: string }) {
  const nights = checkIn && checkOut ? Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86400000) : 0;
  const m = pence(v.monthly);
  const plan = v.payment === "monthly" && m ? instalments(checkIn, checkOut, m) : [];
  const sym = CURRENCIES.find((c) => c[0] === v.currency)?.[1] ?? "";
  return (<>
    <div className="field"><span className="label-ish">How is the guest paying?</span>
      <div className="seg" role="group" aria-label="How is the guest paying?" style={{ alignSelf: "flex-start" }}>
        <button type="button" aria-pressed={v.payment === "once"} onClick={() => onChange({ ...v, payment: "once" })}>One payment</button>
        <button type="button" aria-pressed={v.payment === "monthly"} onClick={() => onChange({ ...v, payment: "monthly" })}>Monthly</button>
      </div>
      {v.payment === "once" && nights >= 28 && <span className="muted small">Staying {nights} nights? Choose <b>Monthly</b> if they pay rent each month.</span>}
    </div>
    {v.payment === "once" ? <PaidField id={id} total={v.total} currency={v.currency} onChange={(x) => onChange({ ...v, ...x })} /> : <>
      <div className="field"><label htmlFor={`${id}-m`}>Monthly rent</label>
        <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
          <select aria-label="Currency" value={v.currency} onChange={(e) => onChange({ ...v, currency: e.target.value })} style={{ flex: "0 0 108px" }}>{CURRENCIES.map(([c, s]) => <option key={c} value={c}>{s} {c}</option>)}</select>
          <input id={`${id}-m`} type="text" inputMode="decimal" placeholder="e.g. 700" value={v.monthly} onChange={(e) => onChange({ ...v, monthly: e.target.value })} style={{ flex: 1, minWidth: 0 }} />
        </div>
        <span className="muted small">Paid on check-in, then on the same day each month. Each payment shows in the landlord&apos;s statement for the month it&apos;s due.</span>
      </div>
      {plan.length > 0 && <div className="pay-plan" aria-label="Payment plan">
        <b>{plan.length} payment{plan.length === 1 ? "" : "s"} · {money(planTotal(plan) / 100, v.currency)} in total</b>
        <ul>{plan.slice(0, 12).map((p) => <li key={p.n}><span>{dm(p.due)}</span><span className="muted">{p.partial ? `final ${p.nights} night${p.nights === 1 ? "" : "s"}` : `${dm(p.from)} – ${dm(p.to)}`}</span><b>{sym}{(p.amount / 100).toFixed(2)}</b></li>)}</ul>
        {plan.length > 12 && <span className="muted small">and {plan.length - 12} more</span>}
      </div>}
    </>}
  </>);
}

type B = { id: string; guest_name: string | null; guests: number | null; total: string | null; currency: string | null; monthly?: string | null; note: string | null; check_in: string; check_out: string };

/** Change the guest, number of guests, amount paid and note on a direct booking. */
export default function BookingEdit({ b, defaultCurrency, onSaved, onCancel }: { b: B; defaultCurrency?: string; onSaved: (v: Partial<B>) => void; onCancel: () => void }) {
  const [f, setF] = useState({ guestName: b.guest_name ?? "", guests: b.guests ? String(b.guests) : "", payment: (b.monthly ? "monthly" : "once") as Pay["payment"], total: b.total && !b.monthly ? String(Number(b.total)) : "", monthly: b.monthly ? String(Number(b.monthly)) : "", currency: b.currency || defaultCurrency || "GBP", note: b.note ?? "" });
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  return (
    <form className="field" style={{ gap: 12 }} onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try {
        await api(`/api/channels/bookings/${b.id}`, { method: "PATCH", body: f });
        const mp = f.payment === "monthly" ? pence(f.monthly) : null;
        const total = mp ? String(planTotal(instalments(b.check_in, b.check_out, mp)) / 100) : f.total.replace(/[£€$,\s]/g, "");
        onSaved({ guest_name: f.guestName.trim() || null, guests: f.guests ? Number(f.guests) : null, total: total || null, monthly: mp ? String(mp / 100) : null, currency: total ? f.currency : null, note: f.note.trim() || null });
      } catch (x) { setErr((x as Error).message); setBusy(false); }
    }}>
      <div className="field"><label htmlFor="be-g">Guest name</label><input id="be-g" type="text" value={f.guestName} onChange={(e) => setF({ ...f, guestName: e.target.value })} /></div>
      <div className="field"><label htmlFor="be-n">Number of guests <span className="muted">(optional)</span></label><input id="be-n" type="number" min={1} max={100} inputMode="numeric" value={f.guests} onChange={(e) => setF({ ...f, guests: e.target.value })} /></div>
      <PaymentFields id="be-t" v={f} onChange={(v) => setF({ ...f, ...v })} checkIn={b.check_in} checkOut={b.check_out} />
      <div className="field"><label htmlFor="be-note">Note <span className="muted">(optional)</span></label><input id="be-note" type="text" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
      {err && <p className="callout">{err}</p>}
      <div className="row" style={{ gap: 8 }}><button className="btn primary small" disabled={busy}>{busy ? "Saving…" : "Save"}</button><button type="button" className="btn small" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}
