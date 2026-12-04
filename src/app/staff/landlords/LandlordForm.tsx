"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/components/client";

export type L = { id: string; name: string; email: string; phone: string; fee_percent: number; currency: string; has_login: boolean; invited: boolean; last_login_at: string | null; properties: string[]; see_cleaning?: boolean; see_maintenance?: boolean };
export type P = { id: string; name: string; landlord_id: string | null };

/** Add or edit a landlord: details, fee and which homes are theirs. */
export function LandlordForm({ properties, existing, onCancel, onSaved }: { properties: P[]; existing?: L; onCancel?: () => void; onSaved?: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({ name: existing?.name ?? "", email: existing?.email ?? "", phone: existing?.phone ?? "", fee_percent: String(existing?.fee_percent ?? 20), currency: existing?.currency ?? "GBP" });
  const [see, setSee] = useState({ see_cleaning: existing?.see_cleaning ?? false, see_maintenance: existing?.see_maintenance ?? false });
  const [homes, setHomes] = useState<Set<string>>(new Set(existing?.properties ?? []));
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const up = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    try {
      const body = { ...f, ...see, fee_percent: Number(f.fee_percent), properties: [...homes] };
      if (existing) { await api(`/api/staff/landlords/${existing.id}`, { method: "PATCH", body }); onSaved?.(); setBusy(false); }
      else { const r = await api<{ id: string }>("/api/staff/landlords", { body }); router.push(`/staff/landlords/${r.id}?new=1`); }
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  return (
    <form className="ios-card cl-sheet" onSubmit={save}>
      <h3>{existing ? "Details" : "Add a landlord"}</h3>
      <div className="inv-grid">
        <label className="field"><span className="label">Name</span><input value={f.name} onChange={(e) => up("name", e.target.value)} placeholder="Sarah Jones" /></label>
        <label className="field"><span className="label">Email (their sign-in)</span><input type="email" value={f.email} onChange={(e) => up("email", e.target.value)} /></label>
        <label className="field"><span className="label">Mobile (optional)</span><input type="tel" value={f.phone} placeholder="+447700900123" onChange={(e) => up("phone", e.target.value)} /></label>
        <label className="field"><span className="label">Your fee, % of every stay</span><input inputMode="decimal" value={f.fee_percent} onChange={(e) => up("fee_percent", e.target.value)} /></label>
        <label className="field"><span className="label">Currency</span><select value={f.currency} onChange={(e) => up("currency", e.target.value)}><option value="GBP">£ Pound</option><option value="EUR">€ Euro</option><option value="USD">$ Dollar</option></select></label>
      </div>
      <span className="label">Their homes</span>
      {properties.length === 0 ? <p className="muted small">Add your listings first.</p> : <div className="ll-homes">
        {properties.map((p) => {
          const other = p.landlord_id && p.landlord_id !== existing?.id;
          return <label key={p.id}><input type="checkbox" checked={homes.has(p.id)} onChange={(e) => { const n = new Set(homes); if (e.target.checked) n.add(p.id); else n.delete(p.id); setHomes(n); }} />{p.name}{other && <span className="muted small">(another landlord: ticking moves it)</span>}</label>;
        })}
      </div>}
      <span className="label">What they can see</span>
      <p className="muted small" style={{ margin: 0 }}>They always see their stays, earnings and statements. You can also share these, read-only and only for their homes:</p>
      <div className="ll-homes ll-perms">
        <label><input type="checkbox" checked={see.see_cleaning} onChange={(e) => setSee({ ...see, see_cleaning: e.target.checked })} /><span><b>Cleaning</b><span className="muted small">Each clean: when, who cleaned, checklist progress, photos, damage and low supplies.</span></span></label>
        <label><input type="checkbox" checked={see.see_maintenance} onChange={(e) => setSee({ ...see, see_maintenance: e.target.checked })} /><span><b>Maintenance</b><span className="muted small">Repairs at their homes: what was reported, progress, photos, what was done and what it cost.</span></span></label>
      </div>
      {err && <p className="callout" role="alert">{err}</p>}
      <div className="cl-actions"><button className="ios-btn" disabled={busy || !f.name.trim()}>{busy ? "Saving…" : existing ? "Save" : "Add landlord"}</button>{onCancel && <button type="button" className="ios-btn ghost" onClick={onCancel}>Cancel</button>}</div>
    </form>
  );
}
