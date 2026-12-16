"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import StaffGate from "@/components/StaffGate";
import { api } from "@/components/client";
import { channelName, fmtMoney, initials, niceDate, type GuestRow } from "./shared";

export default function Page() {
  return <StaffGate>{(me) => <main className="wrap"><div className="col ios cl"><Guests admin={me.is_admin} /></div></main>}</StaffGate>;
}

type Filter = "all" | "soon" | "returning" | "vip" | "enquired" | "blocked" | "marketing" | "phone";
type Sort = "last" | "stays" | "spent" | "name";

function Guests({ admin }: { admin: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState<GuestRow[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("last");
  const [adding, setAdding] = useState(false);
  const [place, setPlace] = useState("");
  useEffect(() => { api<{ guests: GuestRow[] }>("/api/crm").then((d) => setRows(d.guests)).catch((e) => setErr(e.message)); }, []);

  const today = new Date().toLocaleDateString("en-CA");
  const week = new Date(Date.now() + 7 * 86400000).toLocaleDateString("en-CA");
  const soon = (g: GuestRow) => g.staying || (!!g.next && g.next <= week);
  const shown = useMemo(() => {
    if (!rows) return [];
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const digits = q.replace(/\D/g, "");
    const list = rows.filter((g) => {
      const hay = `${g.name} ${g.email} ${g.tags.join(" ")} ${g.places.join(" ")}`.toLowerCase();
      if (place && !g.placeIds.includes(place)) return false;
      if (words.length && !words.every((w) => hay.includes(w)) && !(digits.length >= 4 && g.phone.replace(/\D/g, "").includes(digits))) return false;
      switch (filter) {
        case "soon": return soon(g);
        case "returning": return g.stays > 1;
        case "vip": return g.tags.includes("VIP");
        case "enquired": return g.stays === 0;
        case "blocked": return g.blocked;
        case "marketing": return g.marketing && !g.blocked;
        case "phone": return !!g.phone;
        default: return true;
      }
    });
    const key = (g: GuestRow) => g.next ?? g.last ?? g.created_at.slice(0, 10);
    return list.sort((a, b) =>
      sort === "name" ? a.name.localeCompare(b.name)
      : sort === "stays" ? b.stays - a.stays || b.nights - a.nights
      : sort === "spent" ? b.spent - a.spent
      : Number(soon(b)) - Number(soon(a)) || key(b).localeCompare(key(a)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, q, filter, sort, place]);

  if (!rows) return err ? <p className="callout">{err}</p> : <p className="muted">Loading your guests…</p>;
  const stayed = rows.filter((g) => g.stays > 0);
  const returning = stayed.filter((g) => g.stays > 1).length;
  const cur = stayed[0]?.currency ?? "GBP";
  const revenue = stayed.filter((g) => g.currency === cur).reduce((a, g) => a + g.spent, 0);
  const filters: [Filter, string][] = [["all", "All"], ["soon", "Here or arriving"], ["returning", "Returning"], ["vip", "VIP"], ["phone", "Has a phone number"], ["enquired", "Asked, not stayed"], ["marketing", "Happy to hear from us"], ["blocked", "Do not rebook"]];
  const placeList = [...new Map(rows.flatMap((g) => g.placeIds.map((id, i) => [id, g.places[i]] as [string, string]))).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const withPhone = rows.filter((g) => g.phone).length;

  return (<>
    <div className="cl-head">
      <div className="grow"><span className="label">Guests</span><h1>Guest CRM</h1>
        <p className="muted">Everyone who has stayed with you or asked about a stay, with their phone number, email and where they stayed. Details are saved here for good, even after Airbnb and other sites hide them, so you can welcome guests back and invite them to book direct.</p></div>
      <div className="crm-head-btns">
        <button className="ios-btn" onClick={() => setAdding(true)}>Add guest</button>
        {admin && <a className="ios-btn ghost" href="/api/crm/export" download>Download list</a>}
      </div>
    </div>

    <div className="crm-stats">
      <div className="ios-card"><span className="muted small">Guests</span><b>{stayed.length}</b><span className="muted small">{rows.length - stayed.length ? `+ ${rows.length - stayed.length} who asked` : "have stayed"}</span></div>
      <div className="ios-card"><span className="muted small">Come back</span><b>{stayed.length ? Math.round((returning / stayed.length) * 100) : 0}%</b><span className="muted small">{returning} returning {returning === 1 ? "guest" : "guests"}</span></div>
      <div className="ios-card"><span className="muted small">Here or arriving</span><b>{rows.filter(soon).length}</b><span className="muted small">in the next 7 days</span></div>
      <div className="ios-card"><span className="muted small">Phone numbers saved</span><b>{withPhone}</b><span className="muted small">{rows.filter((g) => g.email).length} emails saved</span></div>
      <div className="ios-card"><span className="muted small">Bookings value</span><b>{fmtMoney(revenue, cur)}</b><span className="muted small">where the price is known</span></div>
    </div>

    {adding && <AddGuest onDone={(id) => id ? router.push(`/crm/${id}`) : setAdding(false)} />}

    <div className="crm-tools">
      <input type="search" placeholder="Search name, email, phone or tag" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search guests" />
      {placeList.length > 1 && <select value={place} onChange={(e) => setPlace(e.target.value)} aria-label="Where they stayed">
        <option value="">Every listing</option>{placeList.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
      </select>}
      <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort guests">
        <option value="last">Most recent</option><option value="stays">Most stays</option><option value="spent">Most spent</option><option value="name">Name A–Z</option>
      </select>
    </div>
    <div className="crm-chips" role="group" aria-label="Show">
      {filters.map(([k, l]) => <button key={k} className="ios-pill" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}
    </div>

    {!rows.length ? <div className="ios-card"><p className="muted">No guests yet. When bookings with guest names come in from your connected channels or your booking website, guests appear here by themselves. You can also add someone by hand.</p></div>
    : !shown.length ? <p className="muted">No guests match.</p>
    : <>
      <p className="muted small crm2-count">{shown.length} {shown.length === 1 ? "guest" : "guests"}</p>
      <div className="crm2-list">
        <div className="crm2-headrow" aria-hidden="true"><span>Guest</span><span>Contact</span><span>Stayed at</span><span>History</span></div>
        {shown.map((g) => (
          <div key={g.id} className={`crm2-row${g.blocked ? " blocked" : ""}`} onClick={() => router.push(`/crm/${g.id}`)} role="link" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") router.push(`/crm/${g.id}`); }}>
            <div className="crm2-who">
              <span className="crm-av" aria-hidden="true">{initials(g.name)}</span>
              <span className="crm2-name">
                <Link href={`/crm/${g.id}`} onClick={(e) => e.stopPropagation()}><b>{g.name}</b></Link>
                <span className="crm-tags">
                  {g.staying && <span className="ios-pill inv-pill paid">Staying now</span>}
                  {!g.staying && g.next && g.next >= today && <span className="ios-pill inv-pill sent">Arrives {niceDate(g.next)}</span>}
                  {g.blocked && <span className="ios-pill crm-bad">Do not rebook</span>}
                  {g.stays > 1 && !g.tags.includes("Returning") && <span className="ios-pill">Returning</span>}
                  {g.tags.map((t) => <span key={t} className={`ios-pill${t === "VIP" ? " crm-vip" : ""}`}>{t}</span>)}
                </span>
              </span>
            </div>
            <div className="crm2-contact" onClick={(e) => e.stopPropagation()}>
              {g.phone ? <a href={`tel:${g.phone}`} className="crm2-c"><span aria-hidden="true">☎</span>{g.phone}</a> : <span className="crm2-c none">No phone</span>}
              {g.email ? <a href={`mailto:${g.email}`} className="crm2-c"><span aria-hidden="true">✉</span>{g.email}</a> : <span className="crm2-c none">No email</span>}
            </div>
            <div className="crm2-places">{g.places.length ? <>{g.places.slice(0, 2).join(", ")}{g.places.length > 2 && <span className="muted"> +{g.places.length - 2} more</span>}</> : <span className="muted">{g.enquired ? "Asked about a stay" : "—"}</span>}
              {g.channels.length > 0 && <span className="muted small">{g.channels.map(channelName).join(", ")}</span>}</div>
            <div className="crm2-hist">
              {g.stays ? <><b>{g.stays} {g.stays === 1 ? "stay" : "stays"}</b><span className="muted small">{g.nights} {g.nights === 1 ? "night" : "nights"}{g.spent ? ` · ${fmtMoney(g.spent, g.currency)}` : ""}</span>{g.last && <span className="muted small">Last {niceDate(g.last)}</span>}</> : <span className="muted small">No stays yet</span>}
            </div>
          </div>
        ))}
      </div>
    </>}
    <p className="muted small">Guests are matched across bookings by email, then phone number, then exact name. If two people were joined by mistake, open the guest and use “Not this guest” on the stay. If one person appears twice, open one and use “Merge”.</p>
  </>);
}

function AddGuest({ onDone }: { onDone: (id: string | null) => void }) {
  const [f, setF] = useState({ name: "", email: "", phone: "" });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    try { const r = await api<{ id: string }>("/api/crm", { method: "POST", body: f }); onDone(r.id); } catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  return (<form className="ios-card crm-form" onSubmit={save}>
    <h2>Add a guest</h2>
    <label className="field"><span className="label">Name</span><input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></label>
    <label className="field"><span className="label">Email</span><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
    <label className="field"><span className="label">Phone</span><input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
    {err && <p className="callout">{err}</p>}
    <div className="crm-btns"><button className="ios-btn" disabled={busy}>Add guest</button><button type="button" className="ios-btn ghost" onClick={() => onDone(null)}>Cancel</button></div>
  </form>);
}
