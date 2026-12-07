import Link from "next/link";
import { notFound } from "next/navigation";
import { money, siteListings } from "@/lib/booking-site";
import { liveSite } from "@/lib/site-public";
import { photoUrl } from "@/lib/property-profile-server";

export const dynamic = "force-dynamic";

export default async function SiteHome({ params }: { params: Promise<{ handle: string }> }) {
  const site = await liveSite((await params).handle);
  if (!site) notFound();
  const homes = await siteListings(site.account_id);
  const s = site.settings;
  const hero = /^[0-9a-f]{24}$/.test(s.hero) ? photoUrl(s.hero) : homes.find((h) => h.cover)?.cover ?? null;
  return (<main>
    <section className={`st-hero${hero ? "" : " plain"}`} style={hero ? { backgroundImage: `url(${hero})` } : undefined}>
      <div className="st-hero-in">
        <h1>{s.headline || s.name}</h1>
        {s.intro && <p>{s.intro}</p>}
        <a href="#homes" className="st-btn">See our homes</a>
      </div>
    </section>

    <section className="st-wrap st-sec" id="homes">
      <h2>Our homes</h2>
      {homes.length === 0 ? <p className="st-muted">No homes are open for booking just now. Please get in touch.</p> : (
        <div className="st-grid">
          {homes.map((h) => (
            <Link key={h.id} href={`/stay/${site.handle}/${h.slug}`} className="st-card">
              <div className="st-card-img">{h.cover ? <img src={h.cover} alt="" loading="lazy" /> : <span>{h.name.slice(0, 1)}</span>}</div>
              <div className="st-card-body">
                <h3>{h.title}</h3>
                <p className="st-muted">{[h.city, h.sleeps && `Sleeps ${h.sleeps}`, h.bedrooms !== null && (h.bedrooms === 0 ? "Studio" : `${h.bedrooms} bedroom${h.bedrooms === 1 ? "" : "s"}`)].filter(Boolean).join(" · ")}</p>
                {h.nightly !== null && <p className="st-price"><b>{money(h.nightly, h.currency)}</b> a night</p>}
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>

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
