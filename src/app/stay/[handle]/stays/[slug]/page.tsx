import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { money, siteListing } from "@/lib/booking-site";
import { liveSite } from "@/lib/site-public";
import { mainOrigin } from "@/lib/domains";
import { AvailableDays, BookingProvider, BookPanel } from "../../../Booker";
import Gallery from "../../../Gallery";
import StayMap from "../../../Map";
import { MoreList, MoreText } from "../../../More";
import { AmenityIcon } from "../../../icons";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ handle: string; slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { handle, slug } = await params;
  const site = await liveSite(handle);
  const l = site && await siteListing(site.account_id, slug);
  return l ? { title: l.listing.title, description: l.listing.summary.slice(0, 160), openGraph: { images: l.photos.slice(0, 1).map((p) => p.url) } } : { title: "Not found" };
}

export default async function SiteListingPage({ params, searchParams }: P) {
  const { handle, slug } = await params;
  const q = await searchParams;
  const site = await liveSite(handle);
  if (!site) notFound();
  const d = await siteListing(site.account_id, slug);
  if (!d) notFound();
  const l = d.listing;
  const facts = [l.type, l.sleeps && `${l.sleeps} guests`, l.bedrooms !== null && (l.bedrooms === 0 ? "Studio" : `${l.bedrooms} bedroom${l.bedrooms === 1 ? "" : "s"}`),
    l.beds && `${l.beds} bed${l.beds === 1 ? "" : "s"}`, l.bathrooms && `${l.bathrooms} bathroom${l.bathrooms === 1 ? "" : "s"}`].filter(Boolean) as string[];
  const checkIn = one(q.in), checkOut = one(q.out);
  const initial = DATE.test(checkIn) && DATE.test(checkOut) && checkOut > checkIn ? { checkIn, checkOut, guests: Number(one(q.guests)) || undefined } : { guests: Number(one(q.guests)) || undefined };
  // Search engines read this to understand the home (name, photos, place, size).
  const origin = mainOrigin();
  const ld = { "@context": "https://schema.org", "@type": "VacationRental", name: l.title, description: l.summary.slice(0, 500),
    image: d.photos.slice(0, 8).map((p) => origin + p.url), url: `${origin}/stay/${site.handle}/stays/${l.slug}`,
    address: { "@type": "PostalAddress", addressLocality: l.city || undefined, postalCode: d.postcode || undefined, addressCountry: d.country || undefined },
    ...(d.at ? { latitude: d.at.lat, longitude: d.at.lng } : {}),
    containsPlace: { "@type": "Accommodation", occupancy: l.sleeps ? { "@type": "QuantitativeValue", value: l.sleeps } : undefined, numberOfBedrooms: l.bedrooms ?? undefined, numberOfBathroomsTotal: l.bathrooms ?? undefined },
    amenityFeature: d.amenities.slice(0, 30).map((a) => ({ "@type": "LocationFeatureSpecification", name: a, value: true })) };

  return (<BookingProvider site={site.handle} listing={l.slug} instant={l.instant} preview={site.preview} from={l.nightly !== null ? money(l.nightly, l.currency) : null} initial={initial}>
    <main className="st-wrap st-listing">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
      <p className="st-back"><Link href={`/stay/${site.handle}/stays`}>‹ All listings</Link></p>
      <Gallery photos={d.photos} name={l.name} />
      <div className="st-cols">
        <div className="st-main">
          <section className="st-intro">
            <h1>{l.title}</h1>
            <p className="st-facts">{facts.join(" · ")}</p>
            {d.area && <p className="st-muted">{d.area}</p>}
            {l.summary && <MoreText text={l.summary} />}
          </section>
          {d.amenities.length > 0 && <section><h2>Amenities</h2>
            <ul className="st-amen">
              <MoreList count={d.amenities.length} show={6} label={`Show all ${d.amenities.length} amenities`}>
                {d.amenities.map((a) => <li key={a}><AmenityIcon name={a} />{a}</li>)}
              </MoreList>
            </ul>
          </section>}
          <section><h2>Available days</h2><AvailableDays /></section>
          {d.at && <section><h2>Where you&apos;ll be</h2><StayMap pins={[{ ...d.at, label: l.title }]} />{d.area && <p className="st-muted st-small">{d.area}. The exact address is shared once your stay is booked.</p>}</section>}
          {(d.rules.length > 0 || d.houseRules || d.policy) && <section><h2>Good to know</h2>
            {(d.rules.length > 0 || d.houseRules) && <div className="st-know"><h3>House rules</h3>
              {d.rules.length > 0 && <dl className="st-rules">{d.rules.map(([k, v]) => <div key={k}><dt>{k}:</dt> <dd>{v}</dd></div>)}</dl>}
              {d.houseRules && <MoreText text={d.houseRules} lines={2} />}
            </div>}
            {d.policy && <div className="st-know"><h3>Cancellation policy</h3><p><b>{d.policy.name}.</b> {d.policy.text}</p></div>}
          </section>}
          {d.gettingThere && <section><h2>Getting there</h2><MoreText text={d.gettingThere} lines={3} /></section>}
        </div>
        <aside className="st-side"><BookPanel /></aside>
      </div>
    </main>
  </BookingProvider>);
}
