"use client";
import { confirmBox } from "@/lib/dialog";
import Link from "next/link";
import { use, useCallback, useEffect, useMemo, useState } from "react";
import StaffGate from "@/components/StaffGate";
import { api, ago } from "@/components/client";
import { ITEMS, ITEM, SECTIONS, type ItemStatus } from "@/lib/onboarding-items";
import { Icon, Ring, Sheet, ItemForm, StatusPill, ExpiryPill, fmtDate, type Answer, type OFile } from "../kit";
import { ShareSheet, ChecklistPicker } from "../host";

type O = {
  id: string; name: string; address: string; city: string; postcode: string; source: string; contact_name: string; contact_company: string; contact_email: string; contact_phone: string;
  items: string[]; note: string; due_date: string | null; status: string; link_on: boolean; sent_at: string | null; opened_at: string | null; landlord_at: string | null;
  submitted_at: string | null; live_at: string | null; property_id: string | null; property: string | null; created_by: string; created_at: string;
};
type Check = { key: string; title: string; state: string; expires: string | null; note?: string };
type Resp = {
  onboarding: O; link: string | null; answers: Record<string, Answer>; files: (OFile & { uploaded_by: string })[];
  summary: { total: number; provided: number; approved: number; review: number; changes: number; progress: number; checks: Check[]; score: number; stage: string };
  events: { who: string; text: string; at: string }[]; properties: { id: string; name: string }[];
};

export default function OnboardingDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <StaffGate>{(me) => <main className="wrap"><div className="wide ios ob-page">{me.is_admin ? <Detail id={id} hostName={me.account_name} /> : <p className="callout">Only admins can see onboarding.</p>}</div></main>}</StaffGate>;
}

const CHECK_TEXT: Record<string, [string, string]> = {
  ok: ["In date", "st-fixed"], soon: ["Due soon", "amber"], expired: ["Expired", "red"], problem: ["Needs action", "red"], review: ["To review", "amber"], missing: ["Missing", ""], na: ["Doesn't apply", "plain"],
};

function Detail({ id, hostName }: { id: string; hostName: string }) {
  const [d, setD] = useState<Resp | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [share, setShare] = useState(false);
  const [edit, setEdit] = useState<"details" | "checklist" | null>(null);
  const [live, setLive] = useState(false);
  const [msg, setMsg] = useState("");
  const load = useCallback(() => api<Resp>(`/api/onboarding/${id}`).then((r) => { setD(r); setErr(""); return r; }).catch((e) => { setErr(e.message); return null; }), [id]);
  useEffect(() => { load().then(() => { const it = new URLSearchParams(window.location.search).get("item"); if (it) setOpen(it); }); }, [load]);

  const itemApi = useMemo(() => (key: string) => ({
    save: (body: Record<string, unknown>) => api(`/api/onboarding/${id}/items/${key}`, { method: "PUT", body }),
    upload: async (files: File[]) => { const form = new FormData(); files.forEach((f) => form.append("file", f)); await api(`/api/onboarding/${id}/files?item=${key}`, { form }); await load(); },
    remove: async (f: OFile) => { await api(`/api/onboarding/files/${f.id}`, { method: "DELETE" }); await load(); },
  }), [id, load]);

  if (err && !d) return <p className="callout">{err}</p>;
  if (!d) return <p className="muted">Loading…</p>;
  const o = d.onboarding, s = d.summary;
  const items = ITEMS.filter((i) => o.items.includes(i.key));
  const sections = SECTIONS.map((x) => ({ ...x, items: items.filter((i) => i.section === x.key) })).filter((x) => x.items.length);
  const toReview = items.filter((i) => d.answers[i.key]?.status === "submitted");
  const who = o.source === "agent" ? "agent" : "landlord";
  const current = open ? ITEM[open] : null;
  const isLive = o.status === "live";

  async function patch(body: Record<string, unknown>, note?: string) {
    try { await api(`/api/onboarding/${id}`, { method: "PATCH", body }); await load(); if (note) setMsg(note); } catch (e) { setErr((e as Error).message); }
  }
  async function approveAll() {
    for (const i of toReview) await api(`/api/onboarding/${id}/items/${i.key}`, { body: { action: "approve" } }).catch(() => {});
    await load(); setMsg(`Approved ${toReview.length} item${toReview.length > 1 ? "s" : ""}.`);
  }

  return (
    <>
      <Link href="/onboarding" className="ob-back"><Icon name="chev" size={14} />All onboarding</Link>
      <section className="ob-dhead">
        <Ring p={s.progress} size={84} color={s.stage === "Ready to go live" || isLive ? "#30a46c" : "#0a84ff"} />
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="ob-dhead-pills"><span className={`ios-pill ${isLive || s.stage === "Ready to go live" ? "st-fixed" : s.stage === "Ready to review" ? "amber" : "st-assigned"}`}>{s.stage}</span>
            {o.due_date && !isLive && <span className="ios-pill plain">Due {fmtDate(o.due_date)}</span>}</div>
          <h1>{o.name}</h1>
          <p className="muted">{[o.address, o.city, o.postcode].filter(Boolean).join(", ") || "No address yet"}</p>
          <p className="ob-who"><Icon name={o.source === "agent" ? "building" : o.source === "self" ? "home" : "user"} size={15} />
            {o.source === "self" ? "Your own property" : <>{o.contact_name || `No ${who} name`}{o.contact_company ? ` · ${o.contact_company}` : ""}{o.contact_phone && <> · <a href={`tel:${o.contact_phone}`}>{o.contact_phone}</a></>}{o.contact_email && <> · <a href={`mailto:${o.contact_email}`}>{o.contact_email}</a></>}</>}
          </p>
        </div>
        <div className="ob-dhead-acts">
          {o.source !== "self" && o.status !== "archived" && <button className="ios-btn" onClick={() => setShare(true)}><Icon name="send" />{o.sent_at ? "Share link" : `Send to ${who}`}</button>}
          {isLive ? <Link className="ios-btn ghost" href="/staff/properties">View listing</Link>
            : o.status !== "archived" && <button className={`ios-btn ${s.stage === "Ready to go live" ? "" : "ghost"}`} onClick={() => setLive(true)}><Icon name="home" />Go live</button>}
        </div>
      </section>

      {msg && <p className="ob-ok" role="status" onClick={() => setMsg("")}><Icon name="check" size={16} />{msg}</p>}
      {err && <p className="callout small">{err}</p>}

      {toReview.length > 0 && (
        <div className="ob-banner">
          <Icon name="list" size={20} />
          <div className="grow"><b>{toReview.length} item{toReview.length > 1 ? "s" : ""} ready to review</b><small>{toReview.map((i) => i.title).join(", ")}</small></div>
          <button className="ios-btn ghost" onClick={() => setOpen(toReview[0].key)}>Review</button>
          <button className="ios-btn" onClick={approveAll}>Approve all</button>
        </div>
      )}

      <div className="ob-cols">
        <div className="ob-main">
          {sections.map((sec) => (
            <section key={sec.key} className="ob-section">
              <header>
                <span className="ios-icon sm" style={{ background: sec.color }}><Icon name={sec.icon} size={17} /></span>
                <div className="grow"><h2>{sec.title}</h2></div>
                <span className="ob-count">{sec.items.filter((i) => ["approved", "skipped"].includes(d.answers[i.key]?.status ?? "")).length}/{sec.items.length} approved</span>
              </header>
              <div className="ios-group">
                {sec.items.map((i) => {
                  const a = d.answers[i.key]; const st: ItemStatus = a?.status ?? "todo";
                  const nf = d.files.filter((f) => f.item_key === i.key).length;
                  return (
                    <button key={i.key} className="ios-cell ob-item" onClick={() => setOpen(i.key)}>
                      <span className={`ob-dot ${st === "approved" || st === "skipped" ? "ok" : st === "submitted" ? "sent" : st === "changes" ? "bad" : ""}`} aria-hidden="true">{st === "approved" || st === "skipped" ? <Icon name="check" size={13} stroke={3} /> : null}</span>
                      <span className="grow ob-item-t"><b>{i.title}</b>
                        <small className="muted">{a && st !== "todo" ? `${a.updated_by ? a.updated_by + " · " : ""}${ago(a.updated_at)}` : i.short}</small>
                        <span className="ob-item-tags">{st !== "todo" && <StatusPill s={st} />}{a?.expires_on && <ExpiryPill date={a.expires_on} />}{nf > 0 && <span className="ios-pill plain">{nf} file{nf > 1 ? "s" : ""}</span>}{i.sensitive && st !== "todo" && <span className="ios-pill plain">Encrypted</span>}</span>
                      </span>
                      <Icon name="chev" size={16} />
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>

        <aside className="ob-side">
          <section className="ios-card ob-comp">
            <div className="row" style={{ alignItems: "center", gap: 14 }}>
              <Ring p={s.score} size={60} color={s.checks.some((c) => c.state === "expired" || c.state === "problem") ? "#ff3b30" : s.score === 100 ? "#30a46c" : "#ff9f0a"} label={`Compliance ${s.score}%`} />
              <div className="grow"><h3>Compliance</h3><p className="muted small">{s.checks.length ? `${s.checks.filter((c) => c.state === "ok" || c.state === "soon").length} of ${s.checks.filter((c) => c.state !== "na").length} in place` : "No compliance items on this checklist"}</p></div>
            </div>
            <ul className="ob-checks">
              {s.checks.map((c) => (
                <li key={c.key}>
                  <button onClick={() => setOpen(c.key)}>
                    <span className="grow"><b>{c.title}</b>{c.note && <small className="muted">{c.note}</small>}</span>
                    <span className={`ios-pill ${CHECK_TEXT[c.state][1]}`}>{CHECK_TEXT[c.state][0]}</span>
                  </button>
                  {(c.state === "expired" || c.state === "soon") && o.source !== "self" && (
                    <button className="ob-linkbtn" onClick={async () => {
                      await api(`/api/onboarding/${id}/items/${c.key}`, { body: { action: "changes", note: `Please upload the renewed ${c.title.toLowerCase()}.` } });
                      await load(); setMsg(`Asked for a renewed ${c.title}. Share the link so they can add it.`); setShare(true);
                    }}>Ask {who} for the renewal</button>
                  )}
                </li>
              ))}
            </ul>
            <p className="muted small">A guide to UK rules, not legal advice.</p>
          </section>

          <section className="ios-card">
            <h3>Details</h3>
            <div className="ob-kv">
              <span>Started</span><b>{fmtDate(o.created_at)} by {o.created_by}</b>
              {o.source !== "self" && <><span>Link</span><b>{!o.link_on ? "Switched off" : o.opened_at ? `Opened ${ago(o.opened_at)}` : o.sent_at ? `Sent ${ago(o.sent_at)}, not opened yet` : "Not sent yet"}</b></>}
              {o.submitted_at && <><span>Sent over</span><b>{ago(o.submitted_at)}</b></>}
              {o.property && <><span>Property</span><b>{o.property}</b></>}
            </div>
            {o.note && <p className="ob-quote small"><span>Your note</span>{o.note}</p>}
            <div className="ob-row-btns">
              <button className="ios-btn ghost" onClick={() => setEdit("details")}>Edit details</button>
              <button className="ios-btn ghost" onClick={() => setEdit("checklist")}>Change checklist</button>
              {o.status === "archived" ? <button className="ios-btn ghost" onClick={() => patch({ archive: false }, "Restored.")}>Restore</button>
                : <button className="ios-btn ghost" onClick={async () => (await confirmBox("Archive this onboarding? The link stops working.")) && patch({ archive: true }, "Archived.")}>Archive</button>}
            </div>
          </section>

          <section className="ios-card">
            <h3>Activity</h3>
            <ol className="ob-events">
              {d.events.slice(0, 25).map((e, i) => <li key={i}><b>{e.who}</b> {e.text}<time>{ago(e.at)}</time></li>)}
            </ol>
          </section>
        </aside>
      </div>

      {current && (
        <Sheet title={current.title} sub={current.short} onClose={() => setOpen(null)}>
          <Review id={id} item={current.key} answer={d.answers[current.key]} who={who} onDone={async (m) => { await load(); setMsg(m); setOpen(null); }} />
          <ItemForm key={current.key + (d.answers[current.key]?.updated_at ?? "")} item={current} mode="host" answer={d.answers[current.key]} files={d.files.filter((f) => f.item_key === current.key)}
            api={itemApi(current.key)} onSaved={async (st) => { await load(); setMsg(st === "approved" ? `Saved and approved: ${current.title}.` : st === "skipped" ? `Marked as not applying: ${current.title}.` : `Saved: ${current.title}.`); setOpen(null); }} />
        </Sheet>
      )}
      {share && <ShareSheet o={o} link={d.link} hostName={hostName} onChange={load} onClose={() => setShare(false)} />}
      {edit === "details" && <EditDetails o={o} onClose={() => setEdit(null)} onSave={async (b) => { await patch(b, "Details saved."); setEdit(null); }} />}
      {edit === "checklist" && <EditChecklist items={o.items} onClose={() => setEdit(null)} onSave={async (items) => { await patch({ items }, "Checklist updated."); setEdit(null); }} />}
      {live && <GoLive o={o} properties={d.properties} onClose={() => setLive(false)} onDone={async (created) => { setLive(false); await load(); setMsg(created ? `${o.name} is now one of your listings.` : `${o.name} is linked and live.`); }} ready={s.stage === "Ready to go live"} />}
    </>
  );
}

/** The host's review bar at the top of an item: approve, or send back with a note. */
function Review({ id, item, answer, who, onDone }: { id: string; item: string; answer?: Answer; who: string; onDone: (msg: string) => void }) {
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const st = answer?.status ?? "todo";
  async function act(action: "approve" | "changes") {
    setBusy(true); setErr("");
    try { await api(`/api/onboarding/${id}/items/${item}`, { body: { action, note } }); onDone(action === "approve" ? `Approved: ${ITEM[item].title}.` : `Sent back to the ${who} with your note.`); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  if (st === "todo" && !asking) return <div className="ob-review"><span className="muted small">Not provided yet. Fill it in below, or ask the {who}.</span></div>;
  return (
    <div className="ob-review">
      {!asking ? <>
        <span className="grow"><StatusPill s={st} />{answer?.updated_by && <small className="muted"> {st === "approved" ? "Last changed by" : "From"} {answer.updated_by}</small>}</span>
        {st !== "approved" && st !== "skipped" && <button className="ios-btn" onClick={() => act("approve")} disabled={busy}><Icon name="check" />Approve</button>}
        {st === "skipped" && <button className="ios-btn ghost" onClick={() => act("approve")} disabled={busy}>Agree</button>}
        <button className="ios-btn ghost" onClick={() => setAsking(true)}>Ask for changes</button>
      </> : <div className="ob-ask">
        <textarea autoFocus rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={`What does the ${who} need to change? e.g. "The gas certificate has expired, please upload this year's."`} />
        <div className="ob-actions"><button className="ios-btn ghost" onClick={() => setAsking(false)}>Cancel</button><button className="ios-btn" disabled={!note.trim() || busy} onClick={() => act("changes")}>Send back</button></div>
      </div>}
      {err && <p className="callout small">{err}</p>}
    </div>
  );
}

function EditDetails({ o, onClose, onSave }: { o: O; onClose: () => void; onSave: (b: Record<string, unknown>) => void }) {
  const [f, setF] = useState({ name: o.name, address: o.address, city: o.city, postcode: o.postcode, contactName: o.contact_name, company: o.contact_company, email: o.contact_email, phone: o.contact_phone, note: o.note, due: o.due_date ?? "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Sheet title="Edit details" onClose={onClose}>
      <div className="ob-form">
        <div className="ob-fields">
          <label className="ob-field wide"><span>Property name</span><input type="text" value={f.name} onChange={set("name")} /></label>
          <label className="ob-field wide"><span>Address</span><input type="text" value={f.address} onChange={set("address")} /></label>
          <label className="ob-field"><span>Town or city</span><input type="text" value={f.city} onChange={set("city")} /></label>
          <label className="ob-field"><span>Postcode</span><input type="text" value={f.postcode} onChange={set("postcode")} /></label>
          {o.source !== "self" && <>
            <label className="ob-field"><span>Contact name</span><input type="text" value={f.contactName} onChange={set("contactName")} /></label>
            <label className="ob-field"><span>Company</span><input type="text" value={f.company} onChange={set("company")} /></label>
            <label className="ob-field"><span>Mobile</span><input type="tel" value={f.phone} onChange={set("phone")} /></label>
            <label className="ob-field"><span>Email</span><input type="email" value={f.email} onChange={set("email")} /></label>
            <label className="ob-field"><span>Finish by</span><input type="date" value={f.due} onChange={set("due")} /></label>
            <label className="ob-field wide"><span>Note for them</span><textarea rows={2} value={f.note} onChange={set("note")} /></label>
          </>}
        </div>
        <div className="ob-actions"><button className="ios-btn ghost" onClick={onClose}>Cancel</button><button className="ios-btn" onClick={() => onSave(f)}>Save</button></div>
      </div>
    </Sheet>
  );
}

function EditChecklist({ items, onClose, onSave }: { items: string[]; onClose: () => void; onSave: (items: string[]) => void }) {
  const [v, setV] = useState(items);
  return (
    <Sheet title="Change checklist" sub="Anything you remove keeps what was already sent" onClose={onClose} wide>
      <div className="ob-form"><ChecklistPicker value={v} onChange={setV} />
        <div className="ob-actions"><button className="ios-btn ghost" onClick={onClose}>Cancel</button><button className="ios-btn" disabled={!v.length} onClick={() => onSave(v)}>Save</button></div></div>
    </Sheet>
  );
}

function GoLive({ o, properties, ready, onClose, onDone }: { o: O; properties: { id: string; name: string }[]; ready: boolean; onClose: () => void; onDone: (created: boolean) => void }) {
  const [pid, setPid] = useState(o.property_id ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function go() {
    setBusy(true); setErr("");
    try { const r = await api<{ created: boolean }>(`/api/onboarding/${o.id}/live`, { body: { propertyId: pid || undefined } }); onDone(r.created); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <Sheet title={`Make ${o.name} live`} onClose={onClose}>
      <div className="ob-form">
        {!ready && <div className="ob-note"><Icon name="warn" /><div><b>Not everything is approved yet</b><p>You can still go live and keep collecting. Missing items stay on the checklist.</p></div></div>}
        <label className="ob-field wide"><span>Listing</span>
          <select value={pid} onChange={(e) => setPid(e.target.value)}>
            <option value="">Add it as a new listing</option>{properties.map((p) => <option key={p.id} value={p.id}>Link to {p.name}</option>)}
          </select>
          <small className="muted">{pid ? "Links this onboarding to a listing you already have." : "Adds it to your listings, with its own guest page and stay code. It counts towards your plan."}</small>
        </label>
        {err && <p className="callout small">{err}</p>}
        <div className="ob-actions"><button className="ios-btn ghost" onClick={onClose}>Cancel</button><button className="ios-btn" onClick={go} disabled={busy}>{busy && <span className="spin" />}Go live</button></div>
      </div>
    </Sheet>
  );
}
