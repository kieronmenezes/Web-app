import Link from "next/link";
import type { Metadata } from "next";
import Header from "@/components/Header";
import SiteFooter from "@/components/SiteFooter";
import "../../site.css";
import "./story.css";
import ProgressBar from "./ProgressBar";
import { postBySlug } from "@/lib/blog";
import { SITE_NAME, ldJson, siteUrl } from "@/lib/seo";

/* The founder story: an animated page of its own. Its text also lives in lib/blog.ts so it is listed on the blog and in the sitemap. */
const SLUG = "why-we-started-trustihost";
const post = postBySlug(SLUG)!;

export const metadata: Metadata = {
  title: { absolute: `${post.title} | ${SITE_NAME}` },
  description: post.description,
  alternates: { canonical: `/blog/${SLUG}` },
  openGraph: { title: post.title, description: post.description, url: `/blog/${SLUG}`, type: "article", publishedTime: post.published, section: post.category },
  twitter: { card: "summary_large_image", title: post.title, description: post.description },
};

export default function FounderStory() {
  const url = siteUrl();
  const ld = {
    "@context": "https://schema.org", "@type": "BlogPosting", headline: post.title, description: post.description,
    datePublished: post.published, dateModified: post.updated ?? post.published, articleSection: post.category,
    mainEntityOfPage: `${url}/blog/${SLUG}`, url: `${url}/blog/${SLUG}`, inLanguage: "en-GB", image: `${url}/opengraph-image`,
    author: { "@type": "Organization", name: SITE_NAME, url },
    publisher: { "@type": "Organization", name: SITE_NAME, url, logo: { "@type": "ImageObject", url: `${url}/logo.png` } },
  };
  return (
    <div className="site ed">
      <a className="ed-skip" href="#main">Skip to content</a>
      <Header site />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(ld) }} />
      <main id="main" className="fs">
        <ProgressBar />
        <header className="band hero">
          <div className="wrap grid">
            <div>
              <nav className="crumbs" aria-label="Breadcrumb"><Link href="/blog">Blog</Link> / Our story</nav>
              <h1><span>6 channel managers.</span><span className="l2">2 contracts.</span><span className="l3">£600+ a month for nothing.</span></h1>
              <p className="lead">This is the story of how our founders, running Airbnbs on the side, got so frustrated with the software built for them that they built their own.</p>
              <div className="meta">The TrustiHost story · 4 minute read</div>
              <a className="cue" href="#one"><i />Start the story</a>
            </div>
            <div className="vis stack" aria-hidden="true">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div className="win" key={n}><b><i /><i /><i /></b><em>Channel manager {n}</em><u /><u /><u /><span className="x">✕</span></div>
              ))}
            </div>
          </div>
        </header>

        <section className="band" id="one">
          <div className="wrap grid">
            <div>
              <div className="ch">Chapter one · Two lives</div>
              <h2>By day, big tech.<br /><span className="hl">By night, 30 Airbnbs.</span></h2>
              <p className="lead">Our CEO and his partners worked at one of the biggest tech companies in the world. They spent every working day surrounded by software that simply worked.</p>
              <p>Then they went home to their side hustle: a short-let portfolio of 30 Airbnbs.</p>
              <p>If you host, you already know the truth. Thirty properties is not a side hustle. It&apos;s thirty calendars to keep right, thirty sets of cleans to organise and a constant stream of guests to look after, across every site you list on.</p>
              <p><strong>The properties worked. The software didn&apos;t.</strong></p>
            </div>
            <div className="vis">
              <p className="lead" style={{ marginBottom: 14 }}>So they went looking for the right channel manager.</p>
              <div className="tally" role="img" aria-label="Six channel managers tried">{[1, 2, 3, 4, 5, 6].map((n) => <span key={n}>{n}</span>)}</div>
              <p>They tried one. Then another. Then another. <strong>Six in total.</strong></p>
              <p>Each one did part of the job. Not one of them did all of it. Every switch meant setting everything up again, and hoping this would be the one.</p>
              <p className="lead">It never was.</p>
            </div>
          </div>
        </section>

        <section className="band c2">
          <div className="wrap grid">
            <div className="vis contracts" aria-hidden="true">
              {["A", "B"].map((x) => (
                <div className="doc" key={x}><h3>Software contract {x}</h3><u /><u /><u /><u /><u /><div className="fee">£300+ <small>/ month</small></div><span className="stamp">UNUSED</span></div>
              ))}
              <div className="total"><span className="big">£600+</span><span>every month, for software sitting idle</span></div>
            </div>
            <div>
              <div className="ch">Chapter two · The trap</div>
              <h2>The search ended somewhere <span className="hl">worse</span> than it began.</h2>
              <p className="lead">They ended up in contracts with two of the biggest names in the industry. Over £300 a month each.</p>
              <p>That&apos;s more than £600 every single month, and over £7,200 a year at that rate.</p>
              <p>And here&apos;s the part that still stings: <strong>they weren&apos;t even using them.</strong> The platforms looked powerful on paper, but they never saw the true value in practice. The contracts kept running, the invoices kept arriving, and the real work still got done the hard way.</p>
              <div className="callout">Ever paid for software you don&apos;t use? <span className="hl">So had we.</span></div>
            </div>
          </div>
        </section>

        <section className="band center">
          <div className="wrap">
            <div className="ch" style={{ justifyContent: "center" }}>Chapter three · The question</div>
            <div className="dots" aria-hidden="true">{[1, 2, 3, 4, 5].map((n) => <span key={n}>?</span>)}</div>
            <p className="lead">So they asked around. Other hosts. Property managers. People who had worked in the industry for years. Every conversation came back to the same question.</p>
            <p className="quote">Which channel manager has <span className="hl">everything</span> you need to run a short-let business?</p>
            <p style={{ marginTop: 28 }} className="lead">Nobody had an answer.</p>
            <p>Everyone knew a good tool for one piece of the puzzle. Nobody knew of a single platform that brought it all together.</p>
          </div>
        </section>

        <section className="band">
          <div className="wrap grid">
            <div>
              <div className="ch">Chapter four · The plan</div>
              <h2>They worked in tech.<br /><span className="hl">So why not build it?</span></h2>
              <p className="lead">If the right channel manager didn&apos;t exist, they had the skills to build it.</p>
              <p>So they did. At first it was just for themselves, for their own 30 properties. One platform that did everything they needed, with no lock-in contracts and no paying for features they would never touch.</p>
              <p>It worked. <strong>And that channel manager became TrustiHost.</strong></p>
            </div>
            <div className="vis code" aria-hidden="true">
              <b><i /><i /><i /></b>
              <div><span className="c">{"// the channel manager we always wanted"}</span></div>
              <div><span className="k">sync</span>(airbnb, booking, vrbo, expedia)</div>
              <div><span className="k">onBooking</span> → <span className="s">close dates everywhere</span></div>
              <div><span className="k">onCheckout</span> → <span className="s">book the clean</span></div>
              <div><span className="k">onGuestIssue</span> → <span className="s">alert the team</span></div>
              <div>✓ everything in one place</div>
            </div>
          </div>
        </section>

        <section className="band c4">
          <div className="wrap">
            <div className="grid">
              <div>
                <div className="ch">Chapter five · What we built</div>
                <h2>One booking in.<br /><span className="hl">Everything else handled.</span></h2>
                <p className="lead">A guest books on Airbnb. Within seconds it&apos;s on your TrustiHost calendar, and the same dates close on Booking.com, Vrbo and Expedia.</p>
                <p>The clean books itself for check-out day, with that home&apos;s checklist and a video walkthrough at the end. If something breaks, the guest scans a QR code and your team has the details straight away.</p>
              </div>
              <div className="vis cal" role="img" aria-label="Animated calendar: a new Airbnb booking closes the same dates on Booking.com, Vrbo and Expedia, then a clean is booked">
                <h3>Harbour Loft</h3><small>Sample week · sample data</small>
                <div className="row"><span>Airbnb</span><div className="track"><div className="blk new">New booking · 3 nights</div></div></div>
                {["Booking.com", "Vrbo", "Expedia"].map((x) => (
                  <div className="row" key={x}><span>{x}</span><div className="track"><div className="blk shut">Dates closed</div></div></div>
                ))}
                <div className="toast"><i>✓</i>Double booking prevented on every channel</div>
                <div className="toast"><i>✓</i>Turnover clean booked for check-out day</div>
              </div>
            </div>
            <div className="feats">
              <Link className="feat" href="/platform/channels"><h3>One calendar</h3><p>Airbnb, Booking.com, Vrbo, Expedia, Plum Guide and direct bookings, all in one place.</p></Link>
              <Link className="feat" href="/platform/cleaning"><h3>Cleans that book themselves</h3><p>A job from every check-out, with checklists and video walkthroughs.</p></Link>
              <Link className="feat" href="/platform/maintenance"><h3>Guest support by QR code</h3><p>Step-by-step fixes in 27 languages, with alerts to your team.</p></Link>
              <Link className="feat" href="/#pricing"><h3>No lock-in</h3><p>Priced per listing in pounds. No setup fee and no contract on monthly plans.</p></Link>
            </div>
          </div>
        </section>

        <section className="band fin">
          <div className="wrap">
            <div className="ch" style={{ justifyContent: "center" }}>Chapter six · What&apos;s next</div>
            <h2>We&apos;re building a <span className="hl">household name.</span></h2>
            <p className="lead">We built TrustiHost for ourselves. Now we&apos;re building it for every host in the UK, from a single holiday cottage to hundreds of serviced apartments.</p>
            <p>Our ambition is big. We want TrustiHost to be the first platform every host thinks of, and the biggest in the industry. We&apos;re still hosts at heart, and if you&apos;re paying for software you don&apos;t use, we built this for you.</p>
            <div className="btns">
              <Link className="btn" href="/#demo">Book a free 30-minute demo</Link>
              <Link className="btn o" href="/signup">Get started</Link>
            </div>
            <p className="foot">Hosting. Perfected. · Calendar illustration shows sample data.</p>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
