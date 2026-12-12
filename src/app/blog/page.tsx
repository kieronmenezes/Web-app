import Link from "next/link";
import type { Metadata } from "next";
import Header from "@/components/Header";
import SiteFooter from "@/components/SiteFooter";
import "../site.css";
import { POSTS, dateLabel } from "@/lib/blog";
import { ldJson, siteUrl } from "@/lib/seo";

const title = "Guides for UK Short-Let & Holiday Let Hosts";
const description = "Practical guides for UK short-let and holiday-let hosts: channel managers, double bookings, cleaning checklists, room-by-room lets, landlord statements and software pricing.";

export const metadata: Metadata = {
  title, description,
  alternates: { canonical: "/blog" },
  openGraph: { title: `${title} | TrustiHost`, description, url: "/blog", type: "website" },
};

export default function BlogIndex() {
  const url = siteUrl();
  const ld = {
    "@context": "https://schema.org", "@type": "Blog", name: "TrustiHost Blog", url: `${url}/blog`, description,
    blogPost: POSTS.map((p) => ({ "@type": "BlogPosting", headline: p.title, url: `${url}/blog/${p.slug}`, datePublished: p.published, dateModified: p.updated ?? p.published })),
  };
  const [lead, ...rest] = POSTS;
  return (
    <div className="site ed">
      <a className="ed-skip" href="#main">Skip to content</a>
      <Header site />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(ld) }} />
      <main id="main">
        <div className="ed-wrap" style={{ maxWidth: 1040 }}>
          <section className="lux-hero bl-hero">
            <span className="lux-eyebrow">Guides</span>
            <h1>Guides for short-let hosts</h1>
            <p>Plain-English advice on running holiday lets, serviced accommodation and room-by-room houses in the UK.</p>
          </section>

          <Link href={`/blog/${lead.slug}`} className="bl-card bl-lead">
            <span className="bl-meta"><span className="bl-cat">{lead.category}</span>{lead.minutes} min read</span>
            <h2>{lead.title}</h2>
            <p>{lead.excerpt}</p>
            <span className="bl-more">Read the guide →</span>
          </Link>

          <div className="bl-grid">
            {rest.map((p) => (
              <Link key={p.slug} href={`/blog/${p.slug}`} className="bl-card">
                <span className="bl-meta"><span className="bl-cat">{p.category}</span>{p.minutes} min read</span>
                <h2>{p.title}</h2>
                <p>{p.excerpt}</p>
                <span className="bl-date">{dateLabel(p.updated ?? p.published)}</span>
              </Link>
            ))}
          </div>

          <div className="ed-plan-strip" style={{ margin: "48px 0 72px" }}>
            <div>
              <span className="ed-label">TrustiHost</span>
              <h3 style={{ fontFamily: "var(--serif)", fontWeight: 400, fontSize: "1.6rem", margin: "8px 0 6px" }}>Channel manager, cleaning and maintenance in one place</h3>
              <p className="ed-fine" style={{ margin: 0 }}>Priced per listing, with no setup fee.</p>
            </div>
            <span />
            <Link className="ed-btn" href="/#pricing">See packages</Link>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
