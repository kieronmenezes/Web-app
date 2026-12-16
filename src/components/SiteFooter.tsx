import Link from "next/link";
import { SOLUTIONS } from "@/lib/solutions";
import { AUDIENCES } from "@/lib/site-menu";

/** Footer for every public page. */
export default function SiteFooter() {
  return (
    <footer className="ed-foot">
      <div className="ed-wrap">
        <div className="ed-foot-cols">
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-onbrand.png" alt="TrustiHost" width={150} height={27} />
            <p style={{ maxWidth: "22em" }}>Bookings, cleaning and maintenance for short-let hosts and property managers.</p>
          </div>
          <nav aria-label="Platform"><b>Platform</b>{SOLUTIONS.filter((x) => x.live).map((x) => <Link key={x.key} href={`/platform/${x.key}`}>{x.name}</Link>)}</nav>
          <nav aria-label="Solutions"><b>Who it&apos;s for</b>{AUDIENCES.map((a) => <Link key={a.slug} href={`/solutions/${a.slug}`}>{a.name}</Link>)}</nav>
          <nav aria-label="TrustiHost"><b>TrustiHost</b><Link href="/#pricing">Pricing</Link><Link href="/blog">Guides</Link><Link href="/blog/why-we-started-trustihost">Our story</Link><Link href="/#demo">Book a demo</Link><Link href="/staff">Sign in</Link><Link href="/report">Guest support</Link><Link href="/privacy">Privacy policy</Link></nav>
        </div>
        <div className="ed-foot-fine"><span>© {new Date().getFullYear()} TrustiHost</span><span>Prices exclude VAT where it applies. Names and bookings in screenshots are sample data.</span></div>
      </div>
    </footer>
  );
}
