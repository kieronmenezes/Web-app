"use client";
import { useState } from "react";
import { api } from "./client";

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

type B = { id: string; guest_name: string | null; guests: number | null; total: string | null; currency: string | null; note: string | null };

/** Change the guest, number of guests, amount paid and note on a direct booking. */
export default function BookingEdit({ b, defaultCurrency, onSaved, onCancel }: { b: B; defaultCurrency?: string; onSaved: (v: Partial<B>) => void; onCancel: () => void }) {
  const [f, setF] = useState({ guestName: b.guest_name ?? "", guests: b.guests ? String(b.guests) : "", total: b.total ? String(Number(b.total)) : "", currency: b.currency || defaultCurrency || "GBP", note: b.note ?? "" });
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  return (
    <form className="field" style={{ gap: 12 }} onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr("");
      try {
        await api(`/api/channels/bookings/${b.id}`, { method: "PATCH", body: f });
        const total = f.total.replace(/[£€$,\s]/g, "");
        onSaved({ guest_name: f.guestName.trim() || null, guests: f.guests ? Number(f.guests) : null, total: total || null, currency: total ? f.currency : null, note: f.note.trim() || null });
      } catch (x) { setErr((x as Error).message); setBusy(false); }
    }}>
      <div className="field"><label htmlFor="be-g">Guest name</label><input id="be-g" type="text" value={f.guestName} onChange={(e) => setF({ ...f, guestName: e.target.value })} /></div>
      <div className="field"><label htmlFor="be-n">Number of guests <span className="muted">(optional)</span></label><input id="be-n" type="number" min={1} max={100} inputMode="numeric" value={f.guests} onChange={(e) => setF({ ...f, guests: e.target.value })} /></div>
      <PaidField id="be-t" total={f.total} currency={f.currency} onChange={(v) => setF({ ...f, ...v })} />
      <div className="field"><label htmlFor="be-note">Note <span className="muted">(optional)</span></label><input id="be-note" type="text" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
      {err && <p className="callout">{err}</p>}
      <div className="row" style={{ gap: 8 }}><button className="btn primary small" disabled={busy}>{busy ? "Saving…" : "Save"}</button><button type="button" className="btn small" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}
