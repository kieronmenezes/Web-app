"use client";
import { useEffect, useMemo, useState } from "react";
import { api, shrinkPhoto } from "@/components/client";
import { Ic } from "@/components/AppShell";
import { TOPICS, type Field, type Knowledge, type ProfileData, type Tab } from "@/lib/property-profile";

export type Home = { id: string; name: string; slug: string; city: string; address: string; notes: string; active: boolean; repull: boolean; sites: string[]; code: string | null; kind: "property" | "room"; building: string };
export type Photo = { key: string; url: string; caption: string };
type Secret = { set: true; hint: string };
const SYM: Record<string, string> = { GBP: "£", EUR: "€", USD: "$" };
const dirtyRef = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);

/* ---------------- a form for one tab of settings ---------------- */

export function TabForm({ tab, home, data, canEdit, onSaved, top }: { tab: Tab; home: Home; data: ProfileData; canEdit: boolean; onSaved: (d: ProfileData) => void; top?: React.ReactNode }) {
  const initial = useMemo(() => {
    const v: Record<string, unknown> = { ...(data[tab.key] ?? {}) };
    for (const f of tab.fields) if (f.column) v[f.key] = home[f.column];
    return v;
  }, [tab, data, home]);
  const [vals, setVals] = useState(initial);
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState(""), [err, setErr] = useState("");
  useEffect(() => { setVals(initial); }, [initial]);
  useEffect(() => { if (dirtyRef(vals, initial)) setMsg(""); }, [vals, initial]);
  const dirty = JSON.stringify(vals) !== JSON.stringify(initial);
  const sym = SYM[String(data.base?.currency ?? "GBP")] ?? "£";

  async function save() {
    setBusy(true); setErr(""); setMsg("");
    try { const r = await api<{ data: ProfileData }>(`/api/staff/properties/${home.id}/profile`, { method: "PUT", body: { tab: tab.key, values: vals } }); onSaved(r.data); setMsg("Saved."); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <section className="pd-tab">
      <div className="pd-tab-head">
        <div><h2>{tab.title}</h2><p className="muted">{tab.about}</p></div>
        {canEdit && <div className="pd-save">
          <button className="pd-btn" disabled={!dirty || busy} onClick={() => setVals(initial)}>Discard changes</button>
          <button className="pd-btn primary" disabled={!dirty || busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
        </div>}
      </div>
      {tab.note && <p className="pd-note"><Ic n="note" s={18} />{tab.note}</p>}
      {top}
      <div className="pd-fields">
        {tab.fields.map((f) => (
          <div key={f.key} className={`pd-row${f.type === "checks" || f.type === "textarea" ? " full" : ""}`}>
            <div className="pd-label"><label htmlFor={`f-${tab.key}-${f.key}`}>{f.label}</label>{f.help && <p className="muted small">{f.help}</p>}</div>
            <div className="pd-control"><Control f={f} id={`f-${tab.key}-${f.key}`} v={vals[f.key]} sym={sym} disabled={!canEdit} set={(x) => setVals((o) => ({ ...o, [f.key]: x }))} /></div>
          </div>
        ))}
      </div>
      {(err || msg) && <p className={`callout${msg ? " ok" : ""}`} role="status">{err || msg}</p>}
      {canEdit && dirty && <div className="pd-sticky"><span>You have unsaved changes</span><button className="pd-btn" onClick={() => setVals(initial)}>Discard</button><button className="pd-btn primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button></div>}
    </section>
  );
}

/** Picks someone from the Cleaning team. */
function CleanerPick({ id, v, set, disabled }: { id: string; v: unknown; set: (x: unknown) => void; disabled: boolean }) {
  const [team, setTeam] = useState<{ id: string; name: string; active: boolean; is_cleaner: boolean; cleaning_only: boolean }[] | null>(null);
  useEffect(() => { api<{ team: NonNullable<typeof team> }>("/api/staff/team").then((r) => setTeam(r.team.filter((t) => t.active && (t.cleaning_only || t.is_cleaner)))).catch(() => setTeam([])); }, []);
  if (team && !team.length) return <p className="muted small">No cleaners yet. <a href="/cleaning/team">Add one in Cleaning team</a>, then choose them here.</p>;
  return (<div className="pd-select">
    <select id={id} value={String(v ?? "")} onChange={(e) => set(e.target.value || null)} disabled={disabled || !team}>
      <option value="">{team ? "No usual cleaner: I'll choose each time" : "Loading…"}</option>
      {team?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
    </select>
  </div>);
}

function Control({ f, id, v, set, sym, disabled }: { f: Field; id: string; v: unknown; set: (x: unknown) => void; sym: string; disabled: boolean }) {
  const [editSecret, setEditSecret] = useState(false);
  switch (f.type) {
    case "textarea": return <textarea id={id} rows={4} value={String(v ?? "")} onChange={(e) => set(e.target.value)} placeholder={f.placeholder} disabled={disabled} maxLength={f.maxLen ?? 4000} />;
    case "toggle": return (
      <label className="pd-switch"><input id={id} type="checkbox" role="switch" checked={v === true} disabled={disabled} onChange={(e) => set(e.target.checked)} /><span aria-hidden="true" /><b>{v === true ? "On" : "Off"}</b></label>
    );
    case "time": return <input id={id} type="time" value={String(v ?? "")} onChange={(e) => set(e.target.value)} disabled={disabled} className="pd-short" />;
    case "cleaner": return <CleanerPick id={id} v={v} set={set} disabled={disabled} />;
    case "select": {
      const chosen = f.options?.find((o) => o.v === v);
      return (<div className="pd-select">
        <select id={id} value={String(v ?? "")} onChange={(e) => set(e.target.value || null)} disabled={disabled}>
          <option value="">Choose…</option>{f.options?.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
        </select>
        {chosen?.d && <p className="muted small">{chosen.d}</p>}
      </div>);
    }
    case "checks": {
      const list = Array.isArray(v) ? (v as string[]) : [];
      return <div className="pd-checks" id={id}>{f.options?.map((o) => {
        const on = list.includes(o.v);
        return <button key={o.v} type="button" className={on ? "on" : ""} aria-pressed={on} disabled={disabled} onClick={() => set(on ? list.filter((x) => x !== o.v) : [...list, o.v])}>{on && <Ic n="check" s={15} />}{o.l}</button>;
      })}</div>;
    }
    case "number": case "money": case "percent": {
      const suffix = f.type === "money" ? sym : f.type === "percent" ? "%" : f.suffix;
      return <div className="pd-num"><input id={id} type="number" inputMode="decimal" min={f.min ?? 0} step={f.type === "number" ? 1 : 0.01} value={v === null || v === undefined ? "" : String(v)} onChange={(e) => set(e.target.value === "" ? null : Number(e.target.value))} disabled={disabled} />{suffix && <span>{suffix}</span>}</div>;
    }
    default: {
      if (f.secret && v && typeof v === "object" && !editSecret) return (
        <div className="pd-secret"><span><Ic n="shield" s={16} /> Saved {(v as Secret).hint}</span>{!disabled && <><button type="button" className="pd-link" onClick={() => { setEditSecret(true); set(""); }}>Change</button><button type="button" className="pd-link" onClick={() => set("")}>Remove</button></>}</div>
      );
      return <input id={id} type={f.secret ? "password" : "text"} autoComplete="off" value={typeof v === "string" ? v : ""} onChange={(e) => set(e.target.value)} placeholder={f.placeholder} disabled={disabled} maxLength={f.maxLen ?? 200} />;
    }
  }
}

/* ---------------- photos ---------------- */

export function Photos({ home, photos, setPhotos, canEdit }: { home: Home; photos: Photo[]; setPhotos: (p: Photo[]) => void; canEdit: boolean }) {
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(""), [err, setErr] = useState("");
  const shown = all ? photos : photos.slice(0, 5);
  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setErr("");
    let done = 0;
    for (const f of [...files]) {
      setBusy(`Adding photo ${++done} of ${files.length}…`);
      try {
        const blob = await shrinkPhoto(f, 1800, 0.82).catch(() => f);
        const form = new FormData(); form.append("photo", blob, "photo.jpg");
        const r = await api<{ photos: Photo[] }>(`/api/staff/properties/${home.id}/photos`, { form });
        setPhotos(r.photos);
      } catch (e) { setErr((e as Error).message); break; }
    }
    setBusy("");
  }
  const act = async (body: Record<string, unknown> | null, key: string) => {
    setErr("");
    try {
      const r = body ? await api<{ photos: Photo[] }>(`/api/staff/properties/${home.id}/photos`, { method: "PATCH", body: { key, ...body } })
        : await api<{ photos: Photo[] }>(`/api/staff/properties/${home.id}/photos?key=${key}`, { method: "DELETE" });
      setPhotos(r.photos);
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="pd-photos">
      <div className="pd-photos-head">
        <div><h3>Photos <em className="pd-count">{photos.length}</em></h3><p className="muted small">The first photo is the cover. It shows on your listings, calendar and Host Connect listings.</p></div>
        {canEdit && <label className="pd-link pd-upload">{busy || "Add photos"}<input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden disabled={!!busy} onChange={(e) => { upload(e.target.files); e.target.value = ""; }} /></label>}
      </div>
      {photos.length === 0 ? (
        canEdit ? <label className="pd-drop"><Ic n="properties" s={28} /><b>Add photos of this listing</b><span className="muted small">JPG, PNG or WebP. Up to 40.</span><input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = ""; }} /></label>
          : <p className="muted small">No photos yet.</p>
      ) : (
        <div className="pd-grid">
          {shown.map((p, i) => (
            <figure key={p.key} className="pd-ph">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={p.caption || `Photo ${i + 1}`} loading="lazy" />
              {i === 0 && <em className="pd-cover">Cover</em>}
              {canEdit && <figcaption>
                {i > 0 && <button type="button" onClick={() => act({ cover: true }, p.key)} title="Make cover">Cover</button>}
                {i > 0 && <button type="button" onClick={() => act({ move: -1 }, p.key)} aria-label="Move earlier">‹</button>}
                {i < photos.length - 1 && <button type="button" onClick={() => act({ move: 1 }, p.key)} aria-label="Move later">›</button>}
                <button type="button" onClick={() => act(null, p.key)} aria-label="Delete photo">✕</button>
              </figcaption>}
            </figure>
          ))}
          {!all && photos.length > 5 && <button type="button" className="pd-more" onClick={() => setAll(true)}>+{photos.length - 5} more</button>}
        </div>
      )}
      {err && <p className="callout">{err}</p>}
    </div>
  );
}

/* ---------------- knowledge hub ---------------- */

export function KnowledgeHub({ home, data, canEdit, onSaved, onNotes, go }: { home: Home; data: ProfileData; canEdit: boolean; onSaved: (k: Knowledge[]) => void; onNotes: (n: string) => void; go: (s: string, t?: string) => void }) {
  const [items, setItems] = useState<Knowledge[]>(data.knowledge ?? []);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<Knowledge>({ id: "", topic: TOPICS[0], title: "", body: "" });
  const [edit, setEdit] = useState<string | null>(null);
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState(home.notes), [noteMsg, setNoteMsg] = useState("");
  useEffect(() => { setItems(data.knowledge ?? []); }, [data.knowledge]);

  async function store(next: Knowledge[]) {
    setBusy(true); setErr("");
    try { const r = await api<{ knowledge: Knowledge[] }>(`/api/staff/properties/${home.id}/profile`, { method: "PUT", body: { knowledge: next } }); setItems(r.knowledge); onSaved(r.knowledge); return true; }
    catch (e) { setErr((e as Error).message); return false; } finally { setBusy(false); }
  }
  const match = (k: Knowledge) => !q.trim() || `${k.topic} ${k.title} ${k.body}`.toLowerCase().includes(q.trim().toLowerCase());
  const used = TOPICS.filter((t) => items.some((k) => k.topic === t && match(k)));

  return (
    <div className="pd-kh">
      <div className="pd-kh-main">
        <p className="pd-banner"><Ic n="book" s={20} /><span><b>The guest assistant answers from this</b><br />When a guest reports a problem or asks a question, the assistant uses what you add here, plus your Details, Guidebook and Upkeep settings. It never sees door, lockbox or alarm codes.</span></p>
        <div className="pd-kh-head">
          <div><h2>Knowledge</h2><p className="muted">What the guest assistant knows about this listing, by topic.</p></div>
          {canEdit && <button className="pd-btn primary" onClick={() => { setAdding(!adding); setDraft({ id: "", topic: TOPICS[0], title: "", body: "" }); }}>{adding ? "Close" : "+ Add item"}</button>}
        </div>
        {adding && <KForm k={draft} setK={setDraft} busy={busy} onCancel={() => setAdding(false)} onSave={async () => { if (await store([...items, draft])) { setAdding(false); setOpen(draft.topic); } }} />}
        <label className="pd-search"><Ic n="search" s={18} /><input type="search" placeholder="Search knowledge" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search knowledge" /></label>
        {err && <p className="callout">{err}</p>}
        {items.length === 0 && !adding && <p className="muted pd-empty">Nothing here yet. Add the things guests ask about most: how the heating works, where the bins go, how to use the TV.</p>}
        {used.map((t) => {
          const list = items.filter((k) => k.topic === t && match(k));
          const isOpen = open === t || !!q.trim();
          return (
            <div key={t} className={`pd-acc${isOpen ? " open" : ""}`}>
              <button className="pd-acc-head" onClick={() => setOpen(open === t ? null : t)} aria-expanded={isOpen}><b>{t}</b><em>{list.length}</em><Ic n="chev" s={18} /></button>
              {isOpen && <div className="pd-acc-body">{list.map((k) => edit === k.id ? (
                <KForm key={k.id} k={k} busy={busy} setK={(x) => setItems(items.map((i) => (i.id === k.id ? x : i)))} onCancel={() => { setItems(data.knowledge ?? []); setEdit(null); }} onSave={async () => { if (await store(items)) setEdit(null); }} />
              ) : (
                <div key={k.id} className="pd-k">
                  <div className="grow"><b>{k.title || "Untitled"}</b><p>{k.body}</p></div>
                  {canEdit && <div className="pd-k-act"><button className="pd-link" onClick={() => setEdit(k.id)}>Edit</button><button className="pd-link danger" onClick={() => store(items.filter((i) => i.id !== k.id))}>Delete</button></div>}
                </div>
              ))}</div>}
            </div>
          );
        })}
      </div>
      <aside className="pd-kh-side">
        <div className="pd-card">
          <h3>General notes</h3>
          <p className="muted small">Anything else the assistant should know: quirks, appliance models, where things are.</p>
          <textarea rows={7} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={!canEdit} maxLength={8000} placeholder={"Fuse box: hallway cupboard.\nBoiler: Worcester Greenstar 30i, utility room."} />
          {canEdit && <button className="pd-btn" disabled={notes === home.notes} onClick={async () => {
            try { await api(`/api/staff/properties/${home.id}`, { method: "PATCH", body: { notes } }); onNotes(notes); setNoteMsg("Saved."); } catch (e) { setNoteMsg((e as Error).message); }
          }}>Save notes</button>}
          {noteMsg && <p className="muted small">{noteMsg}</p>}
        </div>
        <div className="pd-card">
          <h3>Sources</h3>
          <p className="muted small">The assistant also reads these settings:</p>
          <button className="pd-src" onClick={() => go("details", "arrival")}><Ic n="note" s={16} />Arrival: check-in, Wi-Fi, parking</button>
          <button className="pd-src" onClick={() => go("details", "amenities")}><Ic n="note" s={16} />Amenities</button>
          <button className="pd-src" onClick={() => go("details", "rules")}><Ic n="note" s={16} />House rules</button>
          <button className="pd-src" onClick={() => go("guest", "guidebook")}><Ic n="heart" s={16} />Guidebook</button>
          <button className="pd-src" onClick={() => go("operations", "upkeep")}><Ic n="check" s={16} />Upkeep: fuse box, stopcock, bins</button>
        </div>
      </aside>
    </div>
  );
}

function KForm({ k, setK, onSave, onCancel, busy }: { k: Knowledge; setK: (k: Knowledge) => void; onSave: () => void; onCancel: () => void; busy: boolean }) {
  return (
    <div className="pd-kform">
      <div className="pd-kform-row">
        <label><span>Topic</span><select value={k.topic} onChange={(e) => setK({ ...k, topic: e.target.value })}>{TOPICS.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label className="grow"><span>Title</span><input type="text" value={k.title} maxLength={120} onChange={(e) => setK({ ...k, title: e.target.value })} placeholder="e.g. How to turn the heating on" /></label>
      </div>
      <label><span>What the assistant should know</span><textarea rows={4} value={k.body} maxLength={3000} onChange={(e) => setK({ ...k, body: e.target.value })} placeholder="e.g. The thermostat is in the hallway. Press the flame button, then turn the dial to 21." /></label>
      <div className="pd-kform-act"><button className="pd-btn" onClick={onCancel}>Cancel</button><button className="pd-btn primary" disabled={busy || (!k.title.trim() && !k.body.trim())} onClick={onSave}>{busy ? "Saving…" : "Save item"}</button></div>
    </div>
  );
}
