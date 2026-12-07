import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { money, quote, siteCards } from "@/lib/booking-site";
import { liveSite } from "@/lib/site-public";
import { toCard } from "@/lib/site-picks";
import { ListingCard } from "../../Cards";
import StayMap from "../../Map";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "All listings" };
type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export default async function Stays({ params, searchParams }: { params: Promise<{ handle: string }>; searchParams: Promise<SP> }) {
  const site = await liveSite((await params).handle);
  if (!site) notFound();
  const q = await searchParams;
  const base = `/stay/${site.handle}`;
  const where = one(q.where), checkIn = one(q.in), checkOut = one(q.out), guests = Math.max(1, Number(one(q.guests)) || 1), map = one(q.map) === "1";
  const want = (Array.isArray(q.a) ? q.a : q.a ? [q.a] : []).slice(0, 8);
  const dates = DATE.test(checkIn) && DATE.test(checkOut) && checkOut > checkIn;
  const all = await siteCards(site.account_id);
  const towns = [...new Map(all.filter((c) => c.city).map((c) => [c.city, all.filter((x) => x.city === c.city).length])).entries()].sort();

  // Filter by what the guest searched for. With dates, only homes free for them (and their price for the stay).
  const fits = all.filter((c) => (!where || c.city === where) && (!c.sleeps || c.sleeps >= guests) && want.every((a) => c.amenities.includes(a)));
  const priced = await Promise.all(fits.map(async (c) => {
    if (!dates) return { c, note: null as string | null };
    try { const p = await quote(site.account_id, c.id, checkIn, checkOut, guests); return { c, note: `· ${money(p.total, p.currency)} total` }; }
    catch { return null; }
  }));
  const shown = priced.filter(Boolean) as { c: (typeof all)[number]; note: string | null }[];
  const keep = (extra: Record<string, string | null>) => {
    const u = new URLSearchParams();
    if (checkIn) u.set("in", checkIn); if (checkOut) u.set("out", checkOut); if (guests > 1) u.set("guests", String(guests));
    if (where) u.set("where", where); for (const a of want) u.append("a", a); if (map) u.set("map", "1");
    for (const [k, v] of Object.entries(extra)) { if (v === null) u.delete(k); else u.set(k, v); }
    const t = u.toString(); return t ? `?${t}` : "";
  };
  const stayQ = dates ? `?in=${checkIn}&out=${checkOut}&guests=${guests}` : guests > 1 ? `?guests=${guests}` : "";
  const pins = shown.filter((x) => x.c.at).map((x) => ({ ...x.c.at!, label: x.c.title, href: `${base}/stays/${x.c.slug}${stayQ}` }));
  const nice = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

  return (<main className="st-wrap st-list-page">
    <h1>Properties</h1>
    {(dates || want.length > 0 || guests > 1) && <p className="st-muted">
      {[dates && `${nice(checkIn)} – ${nice(checkOut)}`, guests > 1 && `${guests} guests`, ...want].filter(Boolean).join(" · ")} · <Link href={`${base}/stays`}>Clear search</Link>
    </p>}
    <div className="st-list-bar">
      <nav className="st-pills" aria-label="Filter by place">
        <Link href={`${base}/stays${keep({ where: null })}`} aria-current={!where ? "page" : undefined}>All ({all.length})</Link>
        {towns.length > 1 && towns.map(([t, n]) => <Link key={t} href={`${base}/stays${keep({ where: t })}`} aria-current={where === t ? "page" : undefined}>{t} ({n})</Link>)}
      </nav>
      {all.some((c) => c.at) && <Link className="st-btn" href={`${base}/stays${keep({ map: map ? null : "1" })}`}>{map ? "Hide map" : "View on map"}</Link>}
    </div>
    {map && pins.length > 0 && <StayMap pins={pins} zoom={14} />}
    {shown.length === 0
      ? <p className="st-empty">{dates ? "No homes are free for those dates. Try other dates, or fewer filters." : "No homes match your search."}</p>
      : <div className="st-grid">{shown.map(({ c, note }) => <ListingCard key={c.id} c={toCard(c, note)} href={`${base}/stays/${c.slug}${stayQ}`} />)}</div>}
  </main>);
}
