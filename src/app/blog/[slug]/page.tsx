import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Header from "@/components/Header";
import SiteFooter from "@/components/SiteFooter";
import "../../site.css";
import { BlogBody } from "@/components/BlogText";
import { POSTS, dateLabel, postBySlug } from "@/lib/blog";
import { SITE_NAME, ldJson, siteUrl } from "@/lib/seo";

/* Posts with a page of their own (e.g. the animated founder story) are skipped here. */
const OWN_PAGE = new Set(["why-we-started-trustihost"]);
export const generateStaticParams = () => POSTS.filter((p) => !OWN_PAGE.has(p.slug)).map((p) => ({ slug: p.slug }));
export const dynamicParams = false;

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = postBySlug((await params).slug);
  if (!p) return {};
  const path = `/blog/${p.slug}`;
  return {
    title: { absolute: p.title.length > 60 ? p.title : `${p.title} | ${SITE_NAME}` },
    description: p.description,
    alternates: { canonical: path },
    openGraph: { title: p.title, description: p.description, url: path, type: "article", publishedTime: p.published, modifiedTime: p.updated ?? p.published, section: p.category },
    twitter: { card: "summary_large_image", title: p.title, description: p.description },
  };
}

export default async function BlogPost({ params }: { params: Promise<{ slug: string }> }) {
  const p = postBySlug((await params).slug);
  if (!p) notFound();
  const url = siteUrl();
  const ld = [
    {
      "@context": "https://schema.org", "@type": "BlogPosting", headline: p.title, description: p.description,
      datePublished: p.published, dateModified: p.updated ?? p.published, articleSection: p.category,
      mainEntityOfPage: `${url}/blog/${p.slug}`, url: `${url}/blog/${p.slug}`, inLanguage: "en-GB",
      image: `${url}/opengraph-image`,
      author: { "@type": "Organization", name: SITE_NAME, url },
      publisher: { "@type": "Organization", name: SITE_NAME, url, logo: { "@type": "ImageObject", url: `${url}/logo.png` } },
    },
    {
      "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: `${url}/` },
        { "@type": "ListItem", position: 2, name: "Blog", item: `${url}/blog` },
        { "@type": "ListItem", position: 3, name: p.title, item: `${url}/blog/${p.slug}` },
      ],
    },
  ];
  const more = POSTS.filter((x) => x.slug !== p.slug).slice(0, 3);
  return (
    <div className="site ed">
      <a className="ed-skip" href="#main">Skip to content</a>
      <Header site />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(ld) }} />
      <main id="main">
        <div className="ed-wrap" style={{ maxWidth: 1040 }}>
          <article className="bl-article">
            <nav className="bl-crumbs" aria-label="Breadcrumb"><Link href="/">Home</Link><span aria-hidden="true">/</span><Link href="/blog">Blog</Link><span aria-hidden="true">/</span><span>{p.category}</span></nav>
            <header>
              <span className="lux-eyebrow">{p.category}</span>
              <h1>{p.title}</h1>
              <p className="bl-standfirst">{p.excerpt}</p>
              <span className="bl-meta"><time dateTime={p.updated ?? p.published}>{dateLabel(p.updated ?? p.published)}</time> · {p.minutes} min read · TrustiHost</span>
            </header>
            <div className="bl-prose"><BlogBody body={p.body} /></div>
            <aside className="bl-cta">
              <div><b>Try it with TrustiHost</b><span>Priced per listing, with no setup fee.</span></div>
              <Link className="btn" href={p.cta.href}>{p.cta.text}</Link>
            </aside>
          </article>

          <section style={{ margin: "64px 0 80px" }}>
            <h2 className="ed-label" style={{ paddingBottom: 12, borderBottom: "1px solid var(--ink)", margin: 0 }}>More guides</h2>
            <div className="bl-grid">
              {more.map((m) => (
                <Link key={m.slug} href={`/blog/${m.slug}`} className="bl-card">
                  <span className="bl-meta"><span className="bl-cat">{m.category}</span>{m.minutes} min read</span>
                  <h2>{m.title}</h2>
                  <p>{m.excerpt}</p>
                </Link>
              ))}
            </div>
          </section>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
