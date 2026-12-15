"use client";
import { useState } from "react";
import { api } from "@/components/client";
import { ITEMS, PRESETS, SECTIONS, SOURCES, type Source } from "@/lib/onboarding-items";
import { Icon, Sheet } from "./kit";

export type ShareTarget = { id: string; name: string; contact_name: string; contact_email: string; contact_phone: string; source: string };

/** Copy, text, email or WhatsApp the private link. */
export function ShareSheet({ o, link: initial, hostName, onClose, onChange }: { o: ShareTarget; link: string | null; hostName: string; onClose: () => void; onChange?: () => void }) {
  const [link, setLink] = useState(initial);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const first = o.contact_name.split(/\s+/)[0] || "there";
  const body = `Hi ${first},\n\nTo hand over ${o.name}, please use this private link to send us the certificates, access details, bills and inventory. It saves as you go, so you can come back to it any time.\n\n${link}\n\nThanks,\n${hostName}`;
  async function act(action: string, via?: string) {
    setErr(""); setMsg(""); setBusy(action + (via ?? ""));
    try {
      const r = await api<{ link: string | null; texted?: boolean }>(`/api/onboarding/${o.id}/link`, { body: { action, via } });
      setLink(r.link);
      if (r.texted) setMsg(`Texted to ${o.contact_phone}.`);
      if (action === "new") setMsg("New link made. The old one no longer works.");
      if (action === "off") setMsg("Link switched off.");
      onChange?.();
      return r.link;
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }
  async function copy() {
    if (!link) return;
    try { await navigator.clipboard.writeText(link); setMsg("Link copied."); } catch { setMsg("Select the link and copy it."); }
    act("sent", "copied");
  }
  const mail = `mailto:${encodeURIComponent(o.contact_email)}?subject=${encodeURIComponent(`Handing over ${o.name}`)}&body=${encodeURIComponent(body)}`;
  const wa = `https://wa.me/${o.contact_phone.replace(/[^\d]/g, "").replace(/^0/, "44")}?text=${encodeURIComponent(body)}`;
  return (
    <Sheet title={o.source === "self" ? "Your onboarding link" : `Send to ${o.contact_name || (o.source === "agent" ? "the agent" : "the landlord")}`} sub="A private link: no account or password needed" onClose={onClose}>
      <div className="ob-share">
        {link ? <>
          <div className="ob-linkbox"><Icon name="link" /><input type="text" readOnly value={link} aria-label="Private link" onFocus={(e) => e.target.select()} /><button className="ios-btn" onClick={copy}>Copy</button></div>
          <div className="ob-share-grid">
            <button className="ob-share-btn" onClick={() => act("text")} disabled={!o.contact_phone || !!busy}><span className="ios-icon sm" style={{ background: "#30d158" }}><Icon name="phone" /></span><b>Text it</b><small>{o.contact_phone || "No mobile number"}</small></button>
            <a className={`ob-share-btn${o.contact_email ? "" : " off"}`} href={o.contact_email ? mail : undefined} onClick={() => o.contact_email && act("sent", "email")}><span className="ios-icon sm" style={{ background: "linear-gradient(125deg, #7a4dd8 0%, #5a35c8 40%, #3b178f 76%, #1f0c4a 100%)" }}><Icon name="send" /></span><b>Email it</b><small>{o.contact_email || "No email address"}</small></a>
            <a className={`ob-share-btn${o.contact_phone ? "" : " off"}`} href={o.contact_phone ? wa : undefined} target="_blank" rel="noreferrer" onClick={() => o.contact_phone && act("sent", "WhatsApp")}><span className="ios-icon sm" style={{ background: "#25d366" }}><Icon name="send" /></span><b>WhatsApp</b><small>Opens WhatsApp with a message ready</small></a>
            <a className="ob-share-btn" href={link} target="_blank" rel="noreferrer"><span className="ios-icon sm" style={{ background: "#8e8e93" }}><Icon name="eye" /></span><b>Preview</b><small>See what they&apos;ll see</small></a>
          </div>
        </> : <p className="muted">The link is switched off. Make a new one to share it again.</p>}
        {msg && <p className="ob-ok" role="status"><Icon name="check" size={16} />{msg}</p>}
        {err && <p className="callout small" role="alert">{err}</p>}
        <div className="ob-share-foot">
          <button className="ios-btn ghost" onClick={() => act("new")} disabled={!!busy}>Make a new link</button>
          {link && <button className="ios-btn ghost" onClick={() => act("off")} disabled={!!busy}>Switch link off</button>}
        </div>
        <p className="muted small">Anyone with the link can add to this checklist, so only send it to the person handing over the property. Making a new link stops the old one working.</p>
      </div>
    </Sheet>
  );
}

/** Choose items, grouped by section. */
export function ChecklistPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const toggle = (k: string) => onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k]);
  return (
    <div className="ob-pick">
      {SECTIONS.map((s) => {
        const items = ITEMS.filter((i) => i.section === s.key);
        const all = items.every((i) => value.includes(i.key));
        return (
          <div key={s.key} className="ob-pick-sec">
            <div className="ob-pick-head">
              <span className="ios-icon sm" style={{ background: s.color }}><Icon name={s.icon} size={16} /></span><b className="grow">{s.title}</b>
              <button type="button" className="ob-linkbtn" onClick={() => onChange(all ? value.filter((k) => !items.some((i) => i.key === k)) : [...new Set([...value, ...items.map((i) => i.key)])])}>{all ? "None" : "All"}</button>
            </div>
            {items.map((i) => (
              <label key={i.key} className="ob-pick-row">
                <input type="checkbox" checked={value.includes(i.key)} onChange={() => toggle(i.key)} />
                <span className="grow"><b>{i.title}</b><small className="muted">{i.short}{i.hostUsually ? " · usually you" : ""}</small></span>
              </label>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** Start onboarding: who it's from, the property, the contact and the checklist. */
export function NewOnboarding({ properties, onClose, onCreated }: { properties: { id: string; name: string }[]; onClose: () => void; onCreated: (id: string, link: string, self: boolean) => void }) {
  const [step, setStep] = useState(0);
  const [source, setSource] = useState<Source>("landlord");
  const [existing, setExisting] = useState("");
  const [f, setF] = useState({ name: "", address: "", city: "", postcode: "", contactName: "", company: "", email: "", phone: "", note: "", due: "" });
  const [items, setItems] = useState<string[]>(PRESETS.landlord);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  function pick(s: Source) { setSource(s); setItems(PRESETS[s]); setStep(1); }
  async function create() {
    setBusy(true); setErr("");
    try {
      const r = await api<{ id: string; link: string }>("/api/onboarding", { body: { source, propertyId: existing || undefined, items, ...f } });
      onCreated(r.id, r.link, source === "self");
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  const who = source === "agent" ? "agent" : "landlord";
  const canNext = step !== 1 || (existing || f.name.trim());
  return (
    <Sheet title="Onboard a property" sub={["Who is it coming from?", "The property", "What to collect"][step]} onClose={onClose} wide>
      <div className="ob-steps" aria-hidden="true">{[0, 1, 2].map((i) => <i key={i} className={i <= step ? "on" : ""} />)}</div>
      {step === 0 && (
        <div className="ob-sources">
          {SOURCES.map((s) => (
            <button key={s.key} className="ob-source" onClick={() => pick(s.key)}>
              <span className="ios-icon" style={{ background: s.key === "landlord" ? "#6a3fd2" : s.key === "agent" ? "#7152de" : "#30a46c" }}><Icon name={s.key === "landlord" ? "user" : s.key === "agent" ? "building" : "home"} size={24} /></span>
              <b>{s.title}</b><small className="muted">{s.blurb}</small>
            </button>
          ))}
        </div>
      )}
      {step === 1 && (
        <div className="ob-form">
          {properties.length > 0 && (
            <label className="ob-field wide"><span>Is it already one of your listings?</span>
              <select value={existing} onChange={(e) => setExisting(e.target.value)}>
                <option value="">No, it&apos;s new</option>{properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
          <div className="ob-fields">
            <label className="ob-field wide"><span>Property name {existing ? "(optional)" : ""}</span><input type="text" value={f.name} onChange={set("name")} placeholder="12 Camden Road, Flat 3" autoFocus /></label>
            <label className="ob-field wide"><span>Address</span><input type="text" value={f.address} onChange={set("address")} /></label>
            <label className="ob-field"><span>Town or city</span><input type="text" value={f.city} onChange={set("city")} /></label>
            <label className="ob-field"><span>Postcode</span><input type="text" value={f.postcode} onChange={set("postcode")} /></label>
          </div>
          {source !== "self" && <>
            <h3 className="ob-sub">The {who}</h3>
            <div className="ob-fields">
              <label className="ob-field"><span>Name</span><input type="text" value={f.contactName} onChange={set("contactName")} /></label>
              <label className="ob-field"><span>{source === "agent" ? "Agency" : "Company (if any)"}</span><input type="text" value={f.company} onChange={set("company")} /></label>
              <label className="ob-field"><span>Mobile</span><input type="tel" value={f.phone} onChange={set("phone")} placeholder="07700 900123" /></label>
              <label className="ob-field"><span>Email</span><input type="email" value={f.email} onChange={set("email")} /></label>
            </div>
          </>}
        </div>
      )}
      {step === 2 && (
        <div className="ob-form">
          <p className="muted small">We&apos;ve picked what a {source === "self" ? "host usually fills in" : `${who} usually provides`}. Untick anything you already have.</p>
          <ChecklistPicker value={items} onChange={setItems} />
          {source !== "self" && <div className="ob-fields">
            <label className="ob-field"><span>Finish by (optional)</span><input type="date" value={f.due} onChange={set("due")} /></label>
            <label className="ob-field wide"><span>A note for them (optional)</span><textarea rows={2} value={f.note} onChange={set("note")} placeholder="Thanks for choosing us! The gas certificate and keys are the most urgent." /></label>
          </div>}
        </div>
      )}
      {err && <p className="callout small" role="alert">{err}</p>}
      {step > 0 && (
        <div className="ob-actions">
          <button className="ios-btn ghost" onClick={() => setStep(step - 1)}>Back</button>
          <span className="grow" />
          {step < 2 ? <button className="ios-btn" disabled={!canNext} onClick={() => setStep(step + 1)}>Next</button>
            : <button className="ios-btn" disabled={busy || !items.length} onClick={create}>{busy && <span className="spin" />}{source === "self" ? "Start" : "Create link"}</button>}
        </div>
      )}
    </Sheet>
  );
}
