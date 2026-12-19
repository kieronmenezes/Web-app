"use client";
import { useEffect, useState } from "react";
import StaffGate, { type Me } from "@/components/StaffGate";
import { api } from "@/components/client";

type Settings = {
  name: string; subdomain: string | null; contactPhone: string; emergencyPhone: string; alertMode: "all" | "escalated";
  address: string | null; rootDomain: string | null; ownDatabase: boolean; isOwner: boolean;
};

export default function SettingsPage() {
  return <StaffGate>{(me) => <main className="wrap"><div className="col" style={{ gap: 18 }}><SettingsForm me={me} /><DeleteAccount me={me} /></div></main>}</StaffGate>;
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
        {!s.isOwner && <p className="muted small">Guest data for your listings is stored in {s.ownDatabase ? "your own separate database" : "a shared database, kept separate by your account"}.</p>}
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
          {s.address ? <p className="small">Your team signs in at <a href={`${s.address}/home`}>{s.address}/home</a>, and your QR codes open {s.address}.</p>
            : <p className="muted small">Personal web addresses are coming soon. Your address is reserved, and your QR codes will switch over automatically once they&apos;re live.</p>}
          {s.address && f.subdomain !== s.subdomain && <p className="callout">Changing your address means QR codes you&apos;ve already printed will stop working. Print new ones from the Listings page.</p>}
        </section>
      )}

      <section className="panel">
        <h3>Shown to guests</h3>
        <div className="field"><label htmlFor="st-contact">Contact number</label><input id="st-contact" type="tel" disabled={!can} value={f.contactPhone} onChange={set("contactPhone")} placeholder="020 7946 0000" />
          <span className="muted small">Shown on the report page so guests can call you for anything that isn&apos;t maintenance.</span></div>
        <div className="field"><label htmlFor="st-emerg">Urgent maintenance number</label><input id="st-emerg" type="tel" disabled={!can} value={f.emergencyPhone} onChange={set("emergencyPhone")} placeholder="07700 900123" />
          <span className="muted small">For urgent problems that aren&apos;t a 999 emergency, like a flood or a lock-out. The assistant gives this number when something can&apos;t wait.</span></div>
      </section>

      <section className="panel">
        <h3>Maintenance alerts</h3>
        <p className="muted small" style={{ marginTop: 0 }}>Your team gets a TrustiHost notification on their phone and browser.</p>
        <div className="st-choice" role="radiogroup" aria-label="When to alert your team">
          <label><input type="radio" name="am" disabled={!can} checked={f.alertMode === "all"} onChange={() => setF({ ...f, alertMode: "all" })} /><span><b>Every new report</b><span>Know about every problem as soon as a guest reports it.</span></span></label>
          <label><input type="radio" name="am" disabled={!can} checked={f.alertMode === "escalated"} onChange={() => setF({ ...f, alertMode: "escalated" })} /><span><b>Only when needed</b><span>When the assistant can&apos;t fix it. Emergencies always alert.</span></span></label>
        </div>
        <p className="muted small">Choose who gets alerts on the Team page.</p>
      </section>

      {err && <p className="callout">{err}</p>}
      {msg && <p className="callout ok">{msg}</p>}
      {can && <button className="btn primary" style={{ alignSelf: "flex-start" }} disabled={busy}>{busy ? "Saving…" : "Save settings"}</button>}
    </form>
  );
}

/** Delete my account: required by the App Store, and anyone can do it themselves here. */
function DeleteAccount({ me }: { me: Me }) {
  const [open, setOpen] = useState(false), [pw, setPw] = useState(""), [word, setWord] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const lastAdmin = me.is_admin;
  async function go() {
    setBusy(true); setErr("");
    try { await api("/api/staff/account/delete", { body: { password: pw, confirm: word } }); window.location.href = "/staff?deleted=1"; }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <section className="panel" id="delete-account">
      <h3>Delete my account</h3>
      <p className="muted small" style={{ marginTop: 0 }}>Removes your login and your personal details from TrustiHost.{lastAdmin ? " If you're the only admin, your whole business account closes too: your subscription is cancelled, your team's logins are switched off, and your business's data is erased within 30 days." : ""} This can&apos;t be undone.</p>
      {me.is_owner ? <p className="muted small">This is the TrustiHost owner account, so it can&apos;t be deleted. Sign in with a test account to try this.</p> : !open ? <button className="btn small" style={{ alignSelf: "flex-start", color: "var(--red)" }} onClick={() => setOpen(true)}>Delete my account…</button> : (
        <div className="col" style={{ gap: 10, maxWidth: 420 }}>
          <div className="field"><label htmlFor="del-pw">Your password</label><input id="del-pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
          <div className="field"><label htmlFor="del-word">Type DELETE to confirm</label><input id="del-word" type="text" autoCapitalize="characters" value={word} onChange={(e) => setWord(e.target.value)} /></div>
          {err && <p className="callout small" role="alert">{err}</p>}
          <div className="row" style={{ gap: 8 }}>
            <button className="btn small" onClick={() => { setOpen(false); setPw(""); setWord(""); }}>Cancel</button>
            <button className="btn small primary" style={{ background: "var(--red)", borderColor: "var(--red)" }} disabled={busy || !pw || word.trim().toUpperCase() !== "DELETE"} onClick={go}>{busy ? "Deleting…" : "Delete my account"}</button>
          </div>
        </div>
      )}
    </section>
  );
}
