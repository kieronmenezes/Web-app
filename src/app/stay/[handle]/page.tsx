import Link from "next/link";
import { notFound } from "next/navigation";
import { siteCards } from "@/lib/booking-site";
import { liveSite } from "@/lib/site-public";
import { photoUrl } from "@/lib/property-profile-server";
import { filtersFor, toCard } from "@/lib/site-picks";
import { ListingCard } from "../Cards";

export const dynamic = "force-dynamic";
const key = (k: string) => /^[0-9a-f]{24}$/.test(k);

export default async function SiteHome({ params }: { params: Promise<{ handle: string }> }) {
  const site = await liveSite((await params).handle);
  if (!site) notFound();
  const cards = await siteCards(site.account_id);
  const s = site.settings, base = `/stay/${site.handle}`;
  const hero = key(s.hero) ? photoUrl(s.hero) : cards.find((c) => c.photos[0])?.photos[0] ?? null;
  const towns = [...new Set(cards.map((c) => c.city).filter(Boolean))].sort();
  const filters = filtersFor(cards);
  const maxGuests = Math.max(2, ...cards.map((c) => c.sleeps ?? 0));
  const slogan = key(s.slogan_photo) ? photoUrl(s.slogan_photo) : cards.flatMap((c) => c.photos.slice(1, 2))[0] ?? null;
  return (<main>
    <section className={`st-hero${hero ? "" : " plain"}`} style={hero ? { backgroundImage: `url(${hero})` } : undefined}>
      <div className="st-hero-in">
        <h1>{s.headline || s.name}</h1>
        <p className="st-hero-sub">{s.intro || s.name}</p>
        <form className="st-search" action={`${base}/stays`} method="get">
          <label><span>Check-in</span><input type="date" name="in" aria-label="Check-in" /></label>
          <label><span>Check-out</span><input type="date" name="out" aria-label="Check-out" /></label>
          <label><span>Guests</span><select name="guests" defaultValue="1">{Array.from({ length: maxGuests }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          {towns.length > 1 && <label><span>Destination</span><select name="where" defaultValue=""><option value="">Anywhere</option>{towns.map((t) => <option key={t}>{t}</option>)}</select></label>}
          {filters.length > 0 && <fieldset className="st-chips"><legend className="st-sr">Must have</legend>
            {filters.map((f) => <label key={f} className="st-chip"><input type="checkbox" name="a" value={f} /><span>{f}</span></label>)}
          </fieldset>}
          <button className="st-btn st-search-go">Search</button>
        </form>
      </div>
    </section>

    <section className="st-wrap st-sec" id="homes">
      <h2 className="st-center">Our top properties</h2>
      {cards.length === 0 ? <p className="st-muted st-center">No homes are open for booking just now. Please get in touch.</p> : <>
        <div className="st-grid">{cards.slice(0, 6).map((c) => <ListingCard key={c.id} c={toCard(c)} href={`${base}/stays/${c.slug}`} />)}</div>
        {cards.length > 6 && <p className="st-center"><Link href={`${base}/stays`} className="st-btn ghost">See all {cards.length} homes</Link></p>}
      </>}
    </section>

    {s.slogan && <section className="st-wrap st-sec">
      <div className="st-slogan">
        <h2>{s.slogan.split(/(?<=[.!?])\s+/).map((l, i) => <span key={i}>{l}</span>)}</h2>
        {slogan && <img src={slogan} alt="" loading="lazy" />}
      </div>
    </section>}

    {s.about && <section className="st-wrap st-sec st-about" id="about">
      <h2>About us</h2>
      {s.about.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}
    </section>}

    <section className="st-wrap st-sec st-why">
      <div><b>Best price</b><span>No booking site fees when you book here.</span></div>
      <div><b>Talk to the host</b><span>Questions go straight to the people who look after the home.</span></div>
      <div><b>Secure dates</b><span>Your dates are held in the host&apos;s calendar as soon as they&apos;re confirmed.</span></div>
    </section>
  </main>);
}
