"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, shrinkPhoto } from "@/components/client";
import { Icon } from "@/app/onboarding/kit";
import { HOST_TYPES, LEVELS, POINTS, RULES, dayLabel, type levelFor } from "@/lib/connect-shared";
import { Avatar, HiddenHint, HostProfileSheet, LevelBadge, Review, ReviewList, type HostCard } from "./parts";

type Data = {
  profile: { display_name: string; tagline: string; host_type: string; bio: string; cities: string[] } | null;
  joined: boolean; public: NonNullable<HostCard> | null; suggested: string; level?: ReturnType<typeof levelFor>;
  history?: { points: number; label: string; date: string }[];
  reviews?: Parameters<typeof ReviewList>[0]["r"];
  toReview?: { offerId: string; ref: string; city: string; check_in: string; check_out: string; theirs: boolean; asLister: boolean; host: HostCard }[];
  waiting?: number;
};

/** Your host profile: photo or logo, about your business, points and level, and reviews from other hosts. */
export default function MyProfile({ onChange }: { onChange?: () => void }) {
  const [d, setD] = useState<Data | null>(null), [err, setErr] = useState("");
  const load = useCallback(() => api<Data>("/api/connect/profile").then((r) => { setD(r); setErr(""); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  if (err) return <p className="callout">{err}</p>;
  if (!d) return <p className="muted">Loading…</p>;
  const changed = async () => { await load(); onChange?.(); window.dispatchEvent(new Event("th:profile")); };
  return (
    <div className="hc-me">
      <Hero d={d} onChange={changed} />
      {!d.joined && (
        <div className="hc-step-card">
          <span className="ios-icon sm" style={{ background: "linear-gradient(125deg, #7a4dd8 0%, #5a35c8 40%, #3b178f 76%, #1f0c4a 100%)" }}><Icon name="swap" size={16} /></span>
          <div className="grow"><b>Join Host Connect to start earning points</b><p className="muted small">Pass on bookings you can&apos;t host, take bookings for your empty nights, and build your reputation with reviews from other hosts.</p>
            <Link className="ios-btn" href="/connect" style={{ marginTop: 8, display: "inline-flex" }}>Join Host Connect</Link></div>
        </div>
      )}
      {d.joined && d.toReview && d.toReview.length > 0 && <ToReview items={d.toReview} onDone={changed} />}
      <div className="hc-me-grid">
        <Editor d={d} onSaved={changed} />
        {d.joined && <Points d={d} />}
      </div>
      {d.joined && d.reviews && (
        <section className="ios-card">
          <div className="row" style={{ alignItems: "baseline", gap: 10 }}><h2 className="grow" style={{ margin: 0 }}>Reviews from other hosts</h2>
            {!!d.waiting && <small className="muted">{d.waiting} review{d.waiting === 1 ? "" : "s"} waiting for the other host</small>}</div>
          <ReviewList r={d.reviews} />
        </section>
      )}
      {d.joined && <section className="ios-card"><h2>The Host Connect rules you agreed to</h2><ol className="hc-rules-list">{RULES.map((r) => <li key={r.title}><b>{r.title}.</b> {r.text}</li>)}</ol></section>}
    </div>
  );
}

function Hero({ d, onChange }: { d: Data; onChange: () => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const name = d.profile?.display_name || d.suggested;
  async function upload(f: File) {
    setBusy(true); setErr("");
    try {
      if (!d.profile) await api("/api/connect/profile", { method: "PUT", body: { displayName: name } });
      const blob = f.type === "image/png" ? f : await shrinkPhoto(f, 600, 0.86);
      const form = new FormData(); form.append("photo", new File([blob], "photo." + (f.type === "image/png" ? "png" : "jpg"), { type: f.type === "image/png" ? "image/png" : "image/jpeg" }));
      await api("/api/connect/profile/photo", { form }); onChange();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function remove() { setBusy(true); try { await api("/api/connect/profile/photo", { method: "DELETE" }); onChange(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } }
  const p = d.public, lv = d.level;
  return (
    <section className="hc-me-hero">
      <div className="hc-me-photo">
        <Avatar name={name} photo={p?.photo} size={112} />
        <button className="hc-me-cam" onClick={() => file.current?.click()} disabled={busy} aria-label="Change photo or logo" title="Change photo or logo">{busy ? <span className="spin" /> : <Icon name="camera" size={18} />}</button>
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
      </div>
      <div className="grow hc-me-id">
        <p className="ob-eyebrow">Your host profile</p>
        <h1>{name}{p?.verified && <span className="hc-ver" title="Verified TrustiHost host"><Icon name="check" size={13} stroke={3.4} /></span>}</h1>
        {d.profile?.tagline && <p className="hc-me-tag">{d.profile.tagline}</p>}
        <div className="hc-me-meta">
          {p && <LevelBadge level={p.level} />}
          {p?.rating ? <span><Icon name="star" size={14} />{p.rating.toFixed(1)} · {p.reviews} review{p.reviews === 1 ? "" : "s"}</span> : <span>No reviews yet</span>}
          {p && <span>{p.transfers} transfer{p.transfers === 1 ? "" : "s"}</span>}
        </div>
        <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
          <button className="ios-btn ghost hc-light" onClick={() => file.current?.click()} disabled={busy}><Icon name="camera" size={15} />{p?.photo ? "Change photo or logo" : "Add a photo or logo"}</button>
          {p?.photo && <button className="ob-linkbtn hc-light-link" onClick={remove} disabled={busy}>Remove</button>}
        </div>
        {err && <p className="callout small">{err}</p>}
      </div>
      {lv && (
        <div className="hc-me-level">
          <small>Points</small><b>{p?.points ?? 0}</b>
          <div className="hc-bar-track"><i style={{ width: `${Math.round(lv.progress * 100)}%`, background: lv.color }} /></div>
          <small>{lv.next ? `${lv.next.toGo} to ${lv.next.name}` : "Top level reached"}</small>
        </div>
      )}
    </section>
  );
}

function Editor({ d, onSaved }: { d: Data; onSaved: () => void }) {
  const p = d.profile;
  const [f, setF] = useState({ displayName: p?.display_name || d.suggested, tagline: p?.tagline ?? "", hostType: p?.host_type ?? "", bio: p?.bio ?? "", cities: (p?.cities ?? []).join(", ") });
  const [msg, setMsg] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => { setF({ ...f, [k]: e.target.value }); setMsg(""); };
  async function save() {
    setBusy(true); setErr(""); setMsg("");
    try { await api("/api/connect/profile", { method: "PUT", body: f }); setMsg("Saved. Other hosts see this straight away."); onSaved(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <section className="ios-card">
      <h2>About your business</h2>
      <p className="muted small">This is what other hosts see when you pass on or take a booking. Never add phone numbers, emails or links: they&apos;re hidden automatically so every transfer stays on TrustiHost.</p>
      <div className="ob-fields">
        <label className="ob-field"><span>Trading name</span><input type="text" maxLength={60} value={f.displayName} onChange={set("displayName")} /></label>
        <label className="ob-field"><span>What kind of host are you?</span><select value={f.hostType} onChange={set("hostType")}><option value="">Choose…</option>{HOST_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label className="ob-field wide"><span>Tagline</span><input type="text" maxLength={90} value={f.tagline} onChange={set("tagline")} placeholder="Design-led serviced apartments across north London" /><HiddenHint text={f.tagline} /></label>
        <label className="ob-field wide"><span>About your business</span><textarea rows={5} maxLength={1200} value={f.bio} onChange={set("bio")} placeholder="How long you've been hosting, how many homes you look after, what guests love about your stays, and how you handle check-in and cleaning." /><HiddenHint text={f.bio} /><small className="muted">{f.bio.length}/1200</small></label>
        <label className="ob-field wide"><span>Towns and cities you host in</span><input type="text" value={f.cities} onChange={set("cities")} placeholder="London, Bath, Bristol" /><small className="muted">We text you when a booking comes up in these places.</small></label>
      </div>
      {msg && <p className="ob-ok"><Icon name="check" size={16} />{msg}</p>}{err && <p className="callout small">{err}</p>}
      <div className="ob-actions"><button className="ios-btn" disabled={busy || !f.displayName.trim()} onClick={save}>{busy && <span className="spin" />}Save profile</button></div>
    </section>
  );
}

function Points({ d }: { d: Data }) {
  return (
    <section className="ios-card hc-points">
      <h2>Points and levels</h2>
      <div className="hc-levels">{LEVELS.map((l) => <div key={l.name} className={d.level && d.level.min >= l.min ? "on" : ""} style={{ "--lv": l.color } as React.CSSProperties}><Icon name="star" size={14} /><b>{l.name}</b><small>{l.min}+</small></div>)}</div>
      <h3 className="hc-h">How to earn</h3>
      <ul className="hc-earn">
        {(["listed", "passed", "took", "reviewed", "five_star"] as const).map((k) => <li key={k}><span>{POINTS[k].label}</span><b>+{POINTS[k].points}</b></li>)}
      </ul>
      <small className="muted">Listing points count for up to 10 bookings a week. If a confirmed transfer is cancelled, its points are taken back.</small>
      <h3 className="hc-h">Recent points</h3>
      {!d.history?.length ? <p className="muted small">No points yet. List a booking you can&apos;t host to earn your first {POINTS.listed.points}.</p> : (
        <ul className="hc-earn hist">{d.history.map((h, i) => <li key={i}><span>{h.label}<small className="muted">{dayLabel(String(h.date).slice(0, 10), true)}</small></span><b className={h.points < 0 ? "neg" : ""}>{h.points > 0 ? "+" : ""}{h.points}</b></li>)}</ul>
      )}
    </section>
  );
}

function ToReview({ items, onDone }: { items: NonNullable<Data["toReview"]>; onDone: () => void }) {
  const [open, setOpen] = useState<string | null>(items[0]?.offerId ?? null), [host, setHost] = useState<string | null>(null), [msg, setMsg] = useState("");
  return (
    <section className="ios-card hc-todo">
      <h2>Reviews to write ({items.length})</h2>
      <p className="muted small">The guest&apos;s details have been handed over, so the transfer is done. Review each other so other hosts know who to trust.</p>
      {msg && <p className="ob-ok"><Icon name="check" size={16} />{msg}</p>}
      {items.map((t) => (
        <div key={t.offerId} className="hc-todo-row">
          <div className="row" style={{ alignItems: "center", gap: 10 }}>
            {t.host && <button className="hc-host link compact" onClick={() => setHost(t.host!.id)}><Avatar name={t.host.name} photo={t.host.photo} size={34} /><div className="grow"><b>{t.host.name}</b><small className="muted">{t.asLister ? "You passed them a booking" : "You took their booking"} · {t.city} · {dayLabel(t.check_in)} · {t.ref}</small></div></button>}
            <span className="grow" />
            {t.theirs && <span className="ios-pill amber">They&apos;ve reviewed you</span>}
            {open !== t.offerId && <button className="ios-btn ghost" onClick={() => setOpen(t.offerId)}>Write review</button>}
          </div>
          {open === t.offerId && <Review offerId={t.offerId} who={t.host?.name ?? "the host"} asLister={t.asLister} onDone={(pub) => { setMsg(pub ? "Review posted. Both reviews are now public." : "Review posted. It'll appear once they review you too."); setOpen(null); onDone(); }} />}
        </div>
      ))}
      {host && <HostProfileSheet id={host} onClose={() => setHost(null)} />}
    </section>
  );
}
