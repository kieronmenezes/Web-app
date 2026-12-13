"use client";
import { confirmBox } from "@/lib/dialog";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";
import { channelName, fmtMoney, initials, niceDate, type GuestRow } from "../shared";

type Stay = { booking_id: string; property_id: string; property: string; channel: string; check_in: string; check_out: string; guests: number | null; total: number | null; currency: string | null };
type Guest = { id: string; name: string; email: string; phone: string; tags: string[]; preferences: string; birthday: string | null; marketing: boolean; blocked: boolean; blocked_reason: string; created_at: string };
type Data = {
  guest: Guest; summary: GuestRow; stays: Stay[]; tags: string[]; whatsapp: string | null;
  notes: { id: string; author: string; body: string; created_at: string }[];
  requests: { id: string; ref: string; status: string; property: string; check_in: string; check_out: string; guests: number; message: string; total: string | null; currency: string | null; created_at: string }[];
  issues: { id: string; ref: number; title: string; status: string; property: string; created_at: string }[];
};

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <StaffGate>{(me) => <main className="wrap"><div className="col ios cl"><GuestPage id={id} admin={me.is_admin} /></div></main>}</StaffGate>;
}

const nightsOf = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

function GuestPage({ id, admin }: { id: string; admin: boolean }) {
  const router = useRouter();
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => api<Data>(`/api/crm/${id}`).then(setD).catch((e) => setErr(e.message));
  useEffect(() => { setD(null); load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function post(body: Record<string, unknown>, done?: string) {
    setBusy(true); setErr(""); setMsg("");
    try { const r = await api<Data & { id?: string }>(`/api/crm/${id}`, { method: "POST", body }); if (r.guest) setD({ ...r, tags: d!.tags }); if (done) setMsg(done); setBusy(false); return r; }
    catch (e) { setErr((e as Error).message); setBusy(false); return null; }
  }

  if (!d) return err ? <><Back /><p className="callout">{err}</p></> : <p className="muted">Loading…</p>;
  const g = d.guest, s = d.summary;
  const today = new Date().toLocaleDateString("en-CA");
  const tel = g.phone.replace(/[^+0-9]/g, "");
  return (<>
    <Back />
    <div className="cl-head crm-top">
      <span className="crm-av big" aria-hidden="true">{initials(g.name)}</span>
      <div className="grow">
        <h1>{g.name}</h1>
        <div className="crm-tags">
          {s.staying && <span className="ios-pill inv-pill paid">Staying now</span>}
          {!s.staying && s.next && <span className="ios-pill inv-pill sent">Arrives {niceDate(s.next)}</span>}
          {g.blocked && <span className="ios-pill crm-bad">Do not rebook</span>}
          {s.stays > 1 && !g.tags.includes("Returning") && <span className="ios-pill">Returning</span>}
          {g.tags.map((t) => <span key={t} className={`ios-pill${t === "VIP" ? " crm-vip" : ""}`}>{t}</span>)}
        </div>
        <div className="crm-contact">
          {g.phone && <a className="ios-btn ghost" href={`tel:${tel}`}>Call</a>}
          {g.email && <a className="ios-btn ghost" href={`mailto:${g.email}`}>Email</a>}
          {d.whatsapp ? <Link className="ios-btn ghost" href={`/whatsapp?c=${d.whatsapp}`}>WhatsApp chat</Link>
            : g.phone && <a className="ios-btn ghost" href={`https://wa.me/${tel.replace("+", "")}`} target="_blank" rel="noopener">WhatsApp</a>}
        </div>
      </div>
    </div>
    {g.blocked && <p className="callout"><b>Do not rebook.</b> {g.blocked_reason || "No reason given."} If they book on your website it comes to you as a request to accept or decline, never as an instant booking.</p>}
    {err && <p className="callout">{err}</p>}
    {msg && <p className="callout ok" role="status">{msg}</p>}

    <div className="crm-stats">
      <div className="ios-card"><span className="muted small">Stays</span><b>{s.stays}</b><span className="muted small">{s.first ? `since ${niceDate(s.first)}` : "none yet"}</span></div>
      <div className="ios-card"><span className="muted small">Nights</span><b>{s.nights}</b><span className="muted small">{s.stays ? `about ${Math.round(s.nights / s.stays)} per stay` : "—"}</span></div>
      <div className="ios-card"><span className="muted small">Spent</span><b>{fmtMoney(s.spent, s.currency)}</b><span className="muted small">where the price is known</span></div>
      <div className="ios-card"><span className="muted small">Booked through</span><b className="crm-small-b">{s.channels.map(channelName).join(", ") || "—"}</b><span className="muted small">{s.enquired ? `${s.enquired} website ${s.enquired === 1 ? "inquiry" : "inquiries"}` : " "}</span></div>
    </div>

    <div className="crm-grid">
      <div className="crm-main">
        <section><h2>Stays</h2>
          {!d.stays.length ? <p className="muted">No stays yet.</p> : <div className="ios-group">
            {d.stays.map((x) => {
              const now = x.check_in <= today && x.check_out > today, future = x.check_in > today;
              return (<div key={x.booking_id} className="ios-cell crm-stay">
                <span className="grow">
                  <b>{x.property}</b>
                  <span className="muted small">{niceDate(x.check_in)} – {niceDate(x.check_out)} · {nightsOf(x.check_in, x.check_out)} nights{x.guests ? ` · ${x.guests} guests` : ""} · {channelName(x.channel)}{x.total !== null ? ` · ${fmtMoney(x.total, x.currency)}` : ""}</span>
                </span>
                {now ? <span className="ios-pill inv-pill paid">Now</span> : future ? <span className="ios-pill inv-pill sent">Upcoming</span> : null}
                {d.stays.length > 1 && <button className="crm-link small" disabled={busy} title="This stay was someone else with the same name"
                  onClick={async () => { if (!(await confirmBox(`Move the ${x.property} stay (${niceDate(x.check_in)}) to a separate guest? Use this when it was a different person with the same name.`))) return; const r = await post({ action: "separate", bookingId: x.booking_id }); if (r?.id) router.push(`/crm/${r.id}`); }}>Not this guest</button>}
              </div>);
            })}
          </div>}
        </section>

        {d.requests.length > 0 && <section><h2>Website requests and questions</h2><div className="ios-group">
          {d.requests.map((r) => <div key={r.id} className="ios-cell"><span className="grow">
            <b>{r.property} · {niceDate(r.check_in)} – {niceDate(r.check_out)}</b>
            <span className="muted small">{({ request: "Request waiting for you", inquiry: "Question", confirmed: "Confirmed", declined: "Declined", cancelled: "Cancelled" } as Record<string, string>)[r.status] ?? r.status} · {r.guests} guests{r.total ? ` · ${fmtMoney(Number(r.total), r.currency)}` : ""} · ref {r.ref} · sent {when(r.created_at)}</span>
            {r.message && <span className="small ws-msg">“{r.message}”</span>}
          </span></div>)}
        </div><p className="small"><Link href="/staff/website?tab=bookings">Open website bookings</Link></p></section>}

        {d.issues.length > 0 && <section><h2>Problems reported during their stays</h2><div className="ios-group">
          {d.issues.map((i) => <Link key={i.id} href={`/staff?issue=${i.id}`} className="ios-cell"><span className="grow"><b>#{i.ref} {i.title}</b><span className="muted small">{i.property} · {when(i.created_at)}</span></span><span className="ios-pill">{i.status.replace(/_/g, " ")}</span></Link>)}
        </div></section>}

        <Notes d={d} busy={busy} post={post} />
      </div>

      <div className="crm-side">
        <Details d={d} reload={(nd, m) => { setD({ ...nd, tags: d.tags }); setMsg(m); setErr(""); }} setErr={setErr} />
        <Merge id={id} busy={busy} post={post} />
        {admin && !d.stays.length && <button className="crm-link danger small" onClick={async () => {
          if (!(await confirmBox(`Delete ${g.name} from your guest list? Their notes are deleted too.`))) return;
          try { await api(`/api/crm/${id}`, { method: "DELETE" }); router.push("/crm"); } catch (e) { setErr((e as Error).message); }
        }}>Delete this guest</button>}
      </div>
    </div>
  </>);
}

function Back() { return <p className="small crm-back"><Link href="/crm">‹ All guests</Link></p>; }

function Notes({ d, busy, post }: { d: Data; busy: boolean; post: (b: Record<string, unknown>, done?: string) => Promise<unknown> }) {
  const [text, setText] = useState("");
  return (<section><h2>Notes</h2>
    <form className="crm-note-form" onSubmit={async (e) => { e.preventDefault(); if (await post({ action: "note", body: text })) setText(""); }}>
      <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="Anything worth remembering: how the stay went, what they liked, what to have ready next time…" aria-label="New note" maxLength={3000} />
      <button className="ios-btn" disabled={busy || !text.trim()}>Add note</button>
    </form>
    {d.notes.length > 0 && <ul className="crm-notes">
      {d.notes.map((n) => <li key={n.id}>
        <p>{n.body}</p>
        <span className="muted small">{n.author || "Team"} · {when(n.created_at)} · <button className="crm-link" disabled={busy} onClick={async () => (await confirmBox("Delete this note?")) && post({ action: "delete-note", noteId: n.id })}>Delete</button></span>
      </li>)}
    </ul>}
  </section>);
}

function Details({ d, reload, setErr }: { d: Data; reload: (d: Data, msg: string) => void; setErr: (m: string) => void }) {
  const g = d.guest;
  const [f, setF] = useState({ name: g.name, email: g.email, phone: g.phone, birthday: g.birthday ?? "", preferences: g.preferences, tags: g.tags, marketing: g.marketing, blocked: g.blocked, blocked_reason: g.blocked_reason });
  const [busy, setBusy] = useState(false);
  const [custom, setCustom] = useState("");
  useEffect(() => { setF({ name: g.name, email: g.email, phone: g.phone, birthday: g.birthday ?? "", preferences: g.preferences, tags: g.tags, marketing: g.marketing, blocked: g.blocked, blocked_reason: g.blocked_reason }); }, [g]);
  const up = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v });
  const toggle = (t: string) => up("tags", f.tags.includes(t) ? f.tags.filter((x) => x !== t) : [...f.tags, t]);
  const allTags = [...new Set([...d.tags, ...f.tags])];
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    try { reload(await api<Data>(`/api/crm/${g.id}`, { method: "PUT", body: f }), "Saved."); } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  }
  return (<form className="ios-card crm-form" onSubmit={save}>
    <h2>Details</h2>
    <label className="field"><span className="label">Name</span><input required value={f.name} onChange={(e) => up("name", e.target.value)} /></label>
    <label className="field"><span className="label">Email</span><input type="email" value={f.email} onChange={(e) => up("email", e.target.value)} /></label>
    <label className="field"><span className="label">Phone</span><input type="tel" value={f.phone} onChange={(e) => up("phone", e.target.value)} placeholder="07700 900123" /></label>
    <label className="field"><span className="label">Birthday</span><input type="date" value={f.birthday} onChange={(e) => up("birthday", e.target.value)} /></label>
    <div className="field"><span className="label">Tags</span>
      <div className="crm-chips">{allTags.map((t) => <button type="button" key={t} className="ios-pill" aria-pressed={f.tags.includes(t)} onClick={() => toggle(t)}>{t}</button>)}</div>
      <div className="crm-addtag"><input type="text" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Your own tag" aria-label="Your own tag" maxLength={30}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (custom.trim() && !f.tags.includes(custom.trim())) up("tags", [...f.tags, custom.trim()]); setCustom(""); } }} />
        <button type="button" className="ios-btn ghost" disabled={!custom.trim()} onClick={() => { if (!f.tags.includes(custom.trim())) up("tags", [...f.tags, custom.trim()]); setCustom(""); }}>Add</button></div>
    </div>
    <label className="field"><span className="label">Preferences</span><textarea rows={4} value={f.preferences} onChange={(e) => up("preferences", e.target.value)} placeholder="e.g. Extra pillows, travels with a small dog, prefers the ground-floor flat, early check-in if possible" maxLength={3000} /></label>
    <label className="pd-switch"><input type="checkbox" role="switch" checked={f.marketing} onChange={(e) => up("marketing", e.target.checked)} /><span aria-hidden="true" />Happy to hear from us about offers</label>
    <p className="muted small">Only switch this on if the guest has agreed. It decides who is in the “Happy to hear from us” download.</p>
    <label className="pd-switch"><input type="checkbox" role="switch" checked={f.blocked} onChange={(e) => up("blocked", e.target.checked)} /><span aria-hidden="true" />Do not rebook</label>
    {f.blocked && <label className="field"><span className="label">Reason (only your team sees this)</span><input type="text" value={f.blocked_reason} onChange={(e) => up("blocked_reason", e.target.value)} maxLength={300} placeholder="e.g. Party in breach of house rules" /></label>}
    <button className="ios-btn" disabled={busy}>{busy ? "Saving…" : "Save details"}</button>
  </form>);
}

function Merge({ id, busy, post }: { id: string; busy: boolean; post: (b: Record<string, unknown>, done?: string) => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<GuestRow[] | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => { if (open && !list) api<{ guests: GuestRow[] }>("/api/crm").then((r) => setList(r.guests.filter((x) => x.id !== id))).catch(() => setList([])); }, [open, list, id]);
  if (!open) return <button className="crm-link small" onClick={() => setOpen(true)}>Same person listed twice? Merge</button>;
  const words = q.trim().toLowerCase();
  const shown = (list ?? []).filter((x) => !words || `${x.name} ${x.email} ${x.phone}`.toLowerCase().includes(words)).slice(0, 8);
  return (<div className="ios-card crm-form">
    <h2>Merge another guest into this one</h2>
    <p className="muted small">Their stays, questions and notes move here, missing details are filled in, and the other entry is removed.</p>
    <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search guests" aria-label="Search guests to merge" autoFocus />
    {!list ? <p className="muted small">Loading…</p> : <div className="ios-group">
      {shown.map((x) => <button key={x.id} className="ios-cell crm-merge-row" disabled={busy} onClick={async () => {
        if (!(await confirmBox(`Merge ${x.name} into this guest? This can't be undone.`))) return;
        if (await post({ action: "merge", from: x.id }, `${x.name} merged in.`)) { setOpen(false); setList(null); }
      }}><span className="grow"><b>{x.name}</b><span className="muted small">{[x.email, x.phone, `${x.stays} stays`].filter(Boolean).join(" · ")}</span></span></button>)}
      {!shown.length && <p className="muted small">No match.</p>}
    </div>}
    <button className="crm-link small" onClick={() => setOpen(false)}>Close</button>
  </div>);
}
