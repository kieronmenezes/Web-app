import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { money, siteListing } from "@/lib/booking-site";
import { liveSite } from "@/lib/site-public";
import Booker from "../../Booker";
import Gallery from "../../Gallery";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ handle: string; slug: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { handle, slug } = await params;
  const site = await liveSite(handle);
  const l = site && await siteListing(site.account_id, slug);
  return l ? { title: l.listing.title, description: l.listing.summary.slice(0, 160) } : { title: "Not found" };
}

export default async function SiteListingPage({ params }: P) {
  const { handle, slug } = await params;
  const site = await liveSite(handle);
  if (!site) notFound();
  const d = await siteListing(site.account_id, slug);
  if (!d) notFound();
  const l = d.listing;
  const facts = [l.type, l.sleeps && `Sleeps ${l.sleeps}`, l.bedrooms !== null && (l.bedrooms === 0 ? "Studio" : `${l.bedrooms} bedroom${l.bedrooms === 1 ? "" : "s"}`),
    l.beds && `${l.beds} bed${l.beds === 1 ? "" : "s"}`, l.bathrooms && `${l.bathrooms} bathroom${l.bathrooms === 1 ? "" : "s"}`].filter(Boolean) as string[];
  return (<main className="st-wrap st-listing">
    <p className="st-back"><Link href={`/stay/${site.handle}#homes`}>‹ All homes</Link></p>
    <h1>{l.title}</h1>
    <p className="st-muted">{[d.area || l.city, ...facts].filter(Boolean).join(" · ")}</p>
    <Gallery photos={d.photos} name={l.name} />
    <div className="st-cols">
      <div className="st-main">
        {l.summary && <section><h2>About this home</h2>{l.summary.split(/\n+/).map((p, i) => <p key={i}>{p}</p>)}</section>}
        {d.amenities.length > 0 && <section><h2>What&apos;s here</h2><ul className="st-amen">{d.amenities.map((a) => <li key={a}>{a}</li>)}</ul></section>}
        {(d.checkin || d.checkout || d.rules.length > 0 || d.houseRules) && <section><h2>House rules</h2>
          <ul className="st-list">
            {d.checkin && <li>Check-in from {d.checkin}</li>}
            {d.checkout && <li>Check-out by {d.checkout}</li>}
            {d.rules.map((r) => <li key={r}>{r}</li>)}
          </ul>
          {d.houseRules && <p className="st-pre">{d.houseRules}</p>}
        </section>}
        {d.policy && <section><h2>Cancellation policy</h2><p><b>{d.policy.name}.</b> {d.policy.text}</p></section>}
        {d.gettingThere && <section><h2>Getting there</h2><p className="st-pre">{d.gettingThere}</p></section>}
      </div>
      <aside className="st-side" id="book">
        <Booker site={site.handle} listing={l.slug} instant={l.instant} from={l.nightly !== null ? `${money(l.nightly, l.currency)}` : null} preview={site.preview} />
      </aside>
    </div>
    <div className="st-mbar"><span>{l.nightly !== null ? <><b>{money(l.nightly, l.currency)}</b> a night</> : <b>{l.name}</b>}</span><a href="#book" className="st-btn">Check dates</a></div>
  </main>);
}
