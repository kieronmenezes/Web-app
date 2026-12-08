"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { shrinkPhoto } from "@/components/client";
import { addMonths, expiryOf, STATUS_TEXT, type Field, type Item, type ItemStatus } from "@/lib/onboarding-items";

export type Answer = { item_key: string; data: Record<string, unknown>; status: ItemStatus; host_note: string; issued_on: string | null; expires_on: string | null; updated_by?: string; updated_at?: string };
export type OFile = { id: string; item_key: string; name: string; mime: string; size: number; url: string; mine?: boolean; uploaded_by?: string };

const PATHS: Record<string, string> = {
  home: "M3 11.5 12 4l9 7.5M5.5 10v10h13V10M10 20v-5.5h4V20",
  shield: "M12 3 4.5 6v5.5c0 4.7 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.8 7.5-9.5V6zM8.8 12.2l2.2 2.2 4.4-4.6",
  key: "M14.5 9.5a4.5 4.5 0 1 1-1.3-3.2 4.5 4.5 0 0 1 1.3 3.2zM13.2 12.8 20 19.6M17 16.6l2-2M15 14.6l1.6-1.6",
  bolt: "M13 3 5 13.5h6L10 21l8-10.5h-6z",
  list: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  phone: "M5 4h3.5l1.5 4-2 1.5a11 11 0 0 0 6.5 6.5l1.5-2 4 1.5V19a1.5 1.5 0 0 1-1.6 1.5A16 16 0 0 1 3.5 5.6 1.5 1.5 0 0 1 5 4z",
  doc: "M7 3h7l5 5v13H7zM14 3v5h5M9.5 13h7M9.5 17h7",
  plus: "M12 5v14M5 12h14",
  check: "M5 12.5 10 17.5 19.5 7",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  eyeoff: "M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3.2 3.9M6.6 7.3C4 9 2.5 12 2.5 12S6 18 12 18c1.6 0 3-.4 4.2-1M9.9 9.9a3 3 0 0 0 4.2 4.2",
  x: "M6 6l12 12M18 6 6 18",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.5M12 7.6h.01",
  send: "M4 12 20 4l-6 16-3-7z",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  warn: "M12 4 2.8 19.5h18.4zM12 10v4.5M12 17.3h.01",
  camera: "M4 8h3l1.5-2.5h7L17 8h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
  chev: "M9 5l7 7-7 7",
  trash: "M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13",
  building: "M4 21V5l8-2v18M12 8h8v13M7 8h2M7 12h2M7 16h2M15 12h2M15 16h2M2.5 21h19",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0",
  star: "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z",
  search: "M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13zM15.5 15.5 20 20",
  swap: "M4 8h13l-3.5-3.5M20 16H7l3.5 3.5",
  chat: "M4 5h16v11H9l-5 4z",
  calendar: "M4 6h16v14H4zM4 10h16M8 3.5v4M16 3.5v4",
  users: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14a6.5 6.5 0 0 1 3.5 6",
  bed: "M3 18V6M3 13h18v5M21 18v-5a3 3 0 0 0-3-3h-7v3M7 10.5a1.5 1.5 0 1 0 0-.01",
  flag: "M5 21V4M5 4h11l-2 4 2 4H5",
};
export function Icon({ name, size = 18, stroke = 2 }: { name: string; size?: number; stroke?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name] ?? PATHS.doc} /></svg>;
}

export function Ring({ p, size = 56, color = "#0a7a3d", label }: { p: number; size?: number; color?: string; label?: string }) {
  const r = 22, c = 2 * Math.PI * r;
  return (
    <span className="ob-ring" style={{ width: size, height: size }} role="img" aria-label={label ?? `${p}% done`}>
      <svg viewBox="0 0 52 52"><circle cx="26" cy="26" r={r} className="bg" /><circle cx="26" cy="26" r={r} className="fg" style={{ stroke: color }} strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(100, p) / 100)} /></svg>
      <b>{p >= 100 ? <Icon name="check" size={size * 0.38} stroke={3} /> : `${p}%`}</b>
    </span>
  );
}

/** A sheet that slides up on phones and floats in the middle on bigger screens. */
export function Sheet({ title, sub, onClose, children, wide }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => { document.body.style.overflow = prev; document.removeEventListener("keydown", key); };
  }, [onClose]);
  return createPortal(
    <div className="ios ob-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`ob-sheet${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="ob-sheet-head">
          <div className="grow"><h2>{title}</h2>{sub && <p className="muted small">{sub}</p>}</div>
          <button className="ob-x" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </header>
        <div className="ob-sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export const STATUS_CLASS: Record<ItemStatus, string> = { todo: "", submitted: "amber", approved: "st-fixed", changes: "red", skipped: "plain" };
const LANDLORD_TEXT: Record<ItemStatus, string> = { todo: "To do", submitted: "Sent", approved: "Approved", changes: "Needs an update", skipped: "Doesn't apply" };
export function StatusPill({ s, landlord }: { s: ItemStatus; landlord?: boolean }) {
  return <span className={`ios-pill ${landlord && s === "submitted" ? "st-assigned" : STATUS_CLASS[s]}`}>{(landlord ? LANDLORD_TEXT : STATUS_TEXT)[s]}</span>;
}
export function ExpiryPill({ date }: { date: string | null }) {
  const e = expiryOf(date);
  if (e === "none") return null;
  const d = new Date(date + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return <span className={`ios-pill ${e === "expired" ? "red" : e === "soon" ? "amber" : "st-fixed"}`}>{e === "expired" ? `Expired ${d}` : `Valid to ${d}`}</span>;
}
export const fmtDate = (iso: string | null | undefined) => iso ? new Date(iso.length === 10 ? iso + "T00:00:00Z" : iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: iso.length === 10 ? "UTC" : undefined }) : "";
const kb = (n: number) => n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`;

/* ---------------- fields ---------------- */

function SecretInput({ id, value, onChange, label }: { id: string; value: string; onChange: (v: string) => void; label: string }) {
  const [show, setShow] = useState(false);
  return (
    <span className="ob-secret">
      <input id={id} type={show ? "text" : "password"} autoComplete="new-password" data-1p-ignore data-lpignore="true" value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} />
      <button type="button" onClick={() => setShow(!show)} aria-label={show ? `Hide ${label}` : `Show ${label}`}><Icon name={show ? "eyeoff" : "eye"} /></button>
    </span>
  );
}

function FieldInput({ f, id, value, onChange }: { f: Field; id: string; value: string; onChange: (v: string) => void }) {
  if (f.type === "long") return <textarea id={id} rows={3} value={value} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} />;
  if (f.type === "secret") return <SecretInput id={id} value={value} onChange={onChange} label={f.label} />;
  if (f.type === "yesno" || (f.type === "select" && f.options && f.options.length <= 3 && f.options.every((o) => o.length < 14)))
    return <span className="ios-seg ob-seg" role="group" aria-labelledby={id + "-l"}>{f.options!.map((o) => <button type="button" key={o} aria-pressed={value === o} onClick={() => onChange(value === o ? "" : o)}>{o}</button>)}</span>;
  if (f.type === "select") return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choose…</option>{f.options!.map((o) => <option key={o}>{o}</option>)}
    </select>
  );
  const type = f.type === "date" ? "date" : f.type === "number" ? "text" : f.type === "phone" ? "tel" : f.type === "email" ? "email" : "text";
  return <input id={id} type={type} inputMode={f.type === "number" ? "decimal" : undefined} value={value} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} />;
}

function Fields({ fields, values, set, prefix }: { fields: Field[]; values: Record<string, unknown>; set: (k: string, v: string) => void; prefix: string }) {
  return (
    <div className="ob-fields">
      {fields.map((f) => {
        const id = `${prefix}-${f.key}`;
        return (
          <label key={f.key} className={`ob-field${f.wide || f.type === "long" ? " wide" : ""}`} htmlFor={id}>
            <span id={id + "-l"}>{f.label}</span>
            <FieldInput f={f} id={id} value={String(values[f.key] ?? "")} onChange={(v) => set(f.key, v)} />
            {f.hint && <small className="muted">{f.hint}</small>}
          </label>
        );
      })}
    </div>
  );
}

/* ---------------- files ---------------- */

export function FileList({ files, canRemove, onRemove }: { files: OFile[]; canRemove?: (f: OFile) => boolean; onRemove?: (f: OFile) => void }) {
  if (!files.length) return null;
  return (
    <ul className="ob-files">
      {files.map((f) => (
        <li key={f.id}>
          <a href={f.url} target="_blank" rel="noreferrer" className="ob-file">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {f.mime.startsWith("image/") && f.mime !== "image/heic" && f.mime !== "image/heif" ? <img src={f.url} alt="" /> : <span className="ob-file-ic"><Icon name="doc" size={22} /></span>}
            <span className="grow"><b>{f.name}</b><small className="muted">{f.mime === "application/pdf" ? "PDF" : "Photo"} · {kb(f.size)}</small></span>
          </a>
          {onRemove && (!canRemove || canRemove(f)) && <button className="ob-file-x" onClick={() => onRemove(f)} aria-label={`Remove ${f.name}`}><Icon name="trash" size={16} /></button>}
        </li>
      ))}
    </ul>
  );
}

/** Turns photos into small JPEGs before upload; PDFs and anything the browser can't read go up as they are. */
async function prepare(files: File[]) {
  const out: File[] = [];
  for (const f of files) {
    if (f.type.startsWith("image/") && f.type !== "image/heic" && f.type !== "image/heif" && f.size > 600_000) {
      try { const b = await shrinkPhoto(f, 2000, 0.85); out.push(new File([b], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" })); continue; } catch { /* send as is */ }
    }
    out.push(f);
  }
  return out;
}

/* ---------------- one checklist item ---------------- */

export type ItemApi = {
  save: (body: Record<string, unknown>) => Promise<unknown>;
  upload: (files: File[]) => Promise<unknown>;
  remove: (f: OFile) => Promise<unknown>;
  canRemove?: (f: OFile) => boolean;
};

/** The form for one checklist item, used by both the host and the landlord. */
export function ItemForm({ item, answer, files, api, mode, onSaved, locked }: {
  item: Item; answer?: Answer; files: OFile[]; api: ItemApi; mode: "host" | "landlord"; onSaved: (status: ItemStatus) => void; locked?: boolean;
}) {
  const [data, setData] = useState<Record<string, unknown>>(() => structuredClone(answer?.data ?? {}));
  const [issued, setIssued] = useState(answer?.issued_on ?? "");
  const [expires, setExpires] = useState(answer?.expires_on ?? "");
  const [autoExp, setAutoExp] = useState(!answer?.expires_on);
  const [skipped, setSkipped] = useState(answer?.status === "skipped");
  const [busy, setBusy] = useState(false);
  const [upBusy, setUpBusy] = useState(false);
  const [err, setErr] = useState("");
  const [why, setWhy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const rows = (data.rows ?? {}) as Record<string, Record<string, string>>;

  function setIssuedDate(v: string) {
    setIssued(v);
    if (autoExp && item.validMonths && v) setExpires(addMonths(v, item.validMonths));
  }
  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setUpBusy(true); setErr("");
    try { await api.upload(await prepare([...list])); } catch (e) { setErr((e as Error).message); } finally { setUpBusy(false); if (input.current) input.current.value = ""; }
  }
  async function save(status?: "submitted") {
    setBusy(true); setErr("");
    try {
      const r = await api.save({ data, issued_on: issued || null, expires_on: expires || null, skipped, ...(status ? { status } : {}) }) as { status: ItemStatus };
      onSaved(r.status);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const needFile = item.files === "required" && !files.length && !skipped;

  return (
    <div className="ob-form">
      {answer?.status === "changes" && answer.host_note && (
        <div className="ob-note"><Icon name="info" /><div><b>{mode === "landlord" ? "Please update this" : "You asked for changes"}</b><p>{answer.host_note}</p></div></div>
      )}
      {locked && <div className="ob-note ok"><Icon name="check" /><div><b>Approved</b><p>This has been checked and approved. Contact the host if something has changed.</p></div></div>}
      {item.why && (
        <div className={`ob-why${why ? " open" : ""}`}>
          <button type="button" onClick={() => setWhy(!why)} aria-expanded={why}><Icon name={item.compliance ? "shield" : "info"} size={16} />{item.compliance ? "What the rules say" : "Why we ask"}<Icon name="chev" size={14} /></button>
          {why && <p>{item.why}</p>}
        </div>
      )}
      <fieldset disabled={locked || busy} className="ob-fs">
        {item.canSkip && (
          <label className="ob-skip">
            <input type="checkbox" checked={skipped} onChange={(e) => setSkipped(e.target.checked)} />
            <span><b>This doesn&apos;t apply</b><small className="muted">{item.canSkip}</small></span>
          </label>
        )}
        {!skipped && <>
          {item.kind === "cert" && (
            <div className="ob-fields">
              <label className="ob-field" htmlFor={`${item.key}-iss`}><span>Date of inspection / issue</span><input id={`${item.key}-iss`} type="date" value={issued} onChange={(e) => setIssuedDate(e.target.value)} /></label>
              <label className="ob-field" htmlFor={`${item.key}-exp`}><span>Valid until</span><input id={`${item.key}-exp`} type="date" value={expires} onChange={(e) => { setExpires(e.target.value); setAutoExp(false); }} />
                {item.validMonths && <small className="muted">{autoExp ? "Worked out from the issue date. " : ""}Usually lasts {item.validMonths >= 12 ? `${item.validMonths / 12} year${item.validMonths > 12 ? "s" : ""}` : `${item.validMonths} months`}.</small>}
              </label>
            </div>
          )}
          {item.fields && <Fields fields={item.fields} values={data} set={(k, v) => setData((d) => ({ ...d, [k]: v }))} prefix={item.key} />}
          {item.rows && (
            <div className="ob-rows">
              {item.rows.rows.map((r) => (
                <div key={r} className="ob-rowcard">
                  <h4>{r}</h4>
                  <Fields fields={item.rows!.fields} values={rows[r] ?? {}} prefix={`${item.key}-${r.replace(/\W+/g, "")}`}
                    set={(k, v) => setData((d) => { const all = { ...((d.rows ?? {}) as Record<string, Record<string, string>>) }; all[r] = { ...(all[r] ?? {}), [k]: v }; return { ...d, rows: all }; })} />
                </div>
              ))}
            </div>
          )}
          {item.files && (
            <div className="ob-upload">
              <div className="row" style={{ alignItems: "center" }}>
                <b>{item.kind === "cert" ? "The certificate" : item.key === "meters" ? "Photos of the meters" : "Files"}</b>
                <span className="muted small">{item.files === "required" ? "Needed" : "Optional"} · PDF or photos</span>
              </div>
              <FileList files={files} canRemove={api.canRemove} onRemove={locked ? undefined : async (f) => { setErr(""); try { await api.remove(f); } catch (e) { setErr((e as Error).message); } }} />
              <label className={`ob-drop${upBusy ? " busy" : ""}`}>
                <input ref={input} type="file" multiple accept="application/pdf,image/*" onChange={(e) => upload(e.target.files)} disabled={upBusy || locked} />
                {upBusy ? <span className="spin" /> : <Icon name="plus" size={20} />}
                <span><b>{upBusy ? "Uploading…" : files.length ? "Add another" : "Add a PDF or photo"}</b><small className="muted">Take a photo or choose a file · up to 4 MB each</small></span>
              </label>
            </div>
          )}
        </>}
      </fieldset>
      {err && <p className="callout small" role="alert">{err}</p>}
      {!locked && (
        <div className="ob-actions">
          {needFile && <span className="muted small">Add the {item.kind === "cert" ? "certificate" : "file"} to finish this one. You can save and come back.</span>}
          <button className="ios-btn" onClick={() => save()} disabled={busy}>{busy ? <span className="spin" /> : null}Save</button>
        </div>
      )}
    </div>
  );
}
