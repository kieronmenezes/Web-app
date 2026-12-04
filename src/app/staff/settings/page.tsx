"use client";
import { useEffect, useState } from "react";
import StaffGate, { type Me } from "@/components/StaffGate";
import { api } from "@/components/client";
import WhatsAppConnect from "@/components/WhatsAppConnect";

type Settings = {
  name: string; subdomain: string | null; contactPhone: string; emergencyPhone: string; alertMode: "all" | "escalated";
  address: string | null; rootDomain: string | null; ownDatabase: boolean; isOwner: boolean;
};

export default function SettingsPage() {
  return <StaffGate>{(me, _s, _a, refresh) => <main className="wrap"><div className="col" style={{ gap: 18 }}><SettingsForm me={me} />{me.is_admin && <div id="whatsapp"><WhatsAppConnect onChange={refresh} /></div>}</div></main>}</StaffGate>;
}

function SettingsForm({ me }: { me: Me }) {
  const [s, setS] = useState<Settings | null>(null);
  const [f, setF] = useState<Settings | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ settings: Settings }>("/api/staff/settings").then((d) => { setS(d.settings); setF(d.settings); }).catch((e) => setErr(e.message)); }, []);
  if (err && !f) return <p className="callout">{err}</p>;
  if (!f || !s) return <p className="muted">Loading…</p>;
  const can = me.is_admin;
  const set = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: k === "subdomain" ? e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") : e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(""); setMsg("");
    try {
      const d = await api<{ settings: Settings }>("/api/staff/settings", { method: "PATCH", body: { name: f!.name, subdomain: f!.subdomain ?? undefined, contactPhone: f!.contactPhone, emergencyPhone: f!.emergencyPhone, alertMode: f!.alertMode } });
      setS(d.settings); setF(d.settings); setMsg("Saved.");
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <form className="field" style={{ gap: 18 }} onSubmit={save}>
      <div className="field" style={{ gap: 4 }}><span className="label">{s.name}</span><h1>Settings</h1></div>
      {!can && <p className="callout">Only an admin can change these settings.</p>}

      <section className="panel">
        <h3>Your business</h3>
        <div className="field"><label htmlFor="st-name">Business name</label><input id="st-name" type="text" disabled={!can} value={f.name} onChange={set("name")} /></div>
        {!s.isOwner && <p className="muted small">Guest data for your properties is stored in {s.ownDatabase ? "your own separate database" : "a shared database, kept separate by your account"}.</p>}
      </section>

      {!s.isOwner && (
        <section className="panel">
          <h3>Your web address</h3>
          <div className="field"><label htmlFor="st-sub">Address</label>
            <div className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
              <span className="muted">https://</span>
              <input id="st-sub" type="text" disabled={!can} value={f.subdomain ?? ""} onChange={set("subdomain")} style={{ maxWidth: 220 }} />
              <span className="muted" style={{ whiteSpace: "nowrap" }}>.{s.rootDomain ?? "trustihost…"}</span>
            </div>
          </div>
          {s.address ? <p className="small">Your team signs in at <a href={`${s.address}/staff`}>{s.address}/staff</a>, and your QR codes open {s.address}.</p>
            : <p className="muted small">Personal web addresses are coming soon. Your address is reserved, and your QR codes will switch over automatically once they&apos;re live.</p>}
          {s.address && f.subdomain !== s.subdomain && <p className="callout">Changing your address means QR codes you&apos;ve already printed will stop working. Print new ones from the Properties page.</p>}
        </section>
      )}

      <section className="panel">
        <h3>Shown to guests</h3>
        <div className="field"><label htmlFor="st-contact">Contact number</label><input id="st-contact" type="tel" disabled={!can} value={f.contactPhone} onChange={set("contactPhone")} placeholder="+44 20 7946 0000" />
          <span className="muted small">Shown on the report page so guests can call you for anything that isn&apos;t maintenance.</span></div>
        <div className="field"><label htmlFor="st-emerg">Urgent maintenance number</label><input id="st-emerg" type="tel" disabled={!can} value={f.emergencyPhone} onChange={set("emergencyPhone")} placeholder="+44 7700 900123" />
          <span className="muted small">For urgent problems that aren&apos;t a 999 emergency, like a flood or a lock-out. The assistant gives this number when something can&apos;t wait.</span></div>
      </section>

      <section className="panel">
        <h3>Text alerts to your team</h3>
        <label className="check"><input type="radio" name="am" disabled={!can} checked={f.alertMode === "all"} onChange={() => setF({ ...f, alertMode: "all" })} /> For every new report</label>
        <label className="check"><input type="radio" name="am" disabled={!can} checked={f.alertMode === "escalated"} onChange={() => setF({ ...f, alertMode: "escalated" })} /> Only when the assistant can&apos;t fix it (emergencies always alert)</label>
        <p className="muted small">Choose who receives alerts, and their numbers, on the Team page.</p>
      </section>

      {err && <p className="callout">{err}</p>}
      {msg && <p className="callout ok">{msg}</p>}
      {can && <button className="btn primary" style={{ alignSelf: "flex-start" }} disabled={busy}>{busy ? "Saving…" : "Save settings"}</button>}
    </form>
  );
}
