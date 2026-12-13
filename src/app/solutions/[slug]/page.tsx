import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Header from "@/components/Header";
import SiteFooter from "@/components/SiteFooter";
import "../../site.css";
import { AUDIENCES, AUDIENCE_GROUPS, audienceBySlug, solutionByKey } from "@/lib/site-menu";
import { PLANS, gbp } from "@/lib/plans";
import { PORTALS } from "@/lib/portals";
import { breadcrumbLd, ldJson } from "@/lib/seo";

export const generateStaticParams = () => AUDIENCES.map((a) => ({ slug: a.slug }));
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const a = audienceBySlug((await params).slug);
  if (!a) return {};
  const title = `Property Management Software for ${a.name}`;
  return { title, description: a.intro, alternates: { canonical: `/solutions/${a.slug}` }, openGraph: { title: `${title} | TrustiHost`, description: a.intro, url: `/solutions/${a.slug}` } };
}

export default async function SolutionPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = audienceBySlug(slug);
  if (!a) notFound();
  const plan = PLANS.find((p) => p.key === a.plan)!;
  const group = AUDIENCE_GROUPS.find((g) => g.key === a.group)!;
  const more = AUDIENCES.filter((x) => x.group === a.group && x.slug !== a.slug);
  const ld = breadcrumbLd([["Home", "/"], ["Who it's for", "/#who"], [a.name, `/solutions/${a.slug}`]]);
  return (
    <div className="site ed">
      <a className="ed-skip" href="#main">Skip to content</a>
      <Header site />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(ld) }} />
      <main id="main">
        <header className="ed-page-head">
          <div className="ed-wrap">
            <nav className="ed-crumbs" aria-label="Breadcrumb"><Link href="/">TrustiHost</Link><span aria-hidden="true">/</span><Link href="/#who">Who it&apos;s for</Link><span aria-hidden="true">/</span><span>{a.name}</span></nav>
            <p className="ed-label" style={{ marginBottom: 18 }}>For {a.name.toLowerCase()}</p>
            <h1>{a.title}</h1>
            <p className="ed-lede">{a.intro}</p>
            <div className="ed-actions">
              <Link className="ed-btn" href={`/signup?plan=${plan.key}`}>Get started</Link>
              <Link className="ed-link" href="/#demo">Book a demo</Link>
            </div>
          </div>
        </header>

        <section className="ed-sec">
          <div className="ed-wrap ed-grid">
            <div className="c-1-5"><h2 style={{ fontSize: "clamp(1.7rem, 3vw, 2.4rem)" }}>The parts you&apos;ll use most</h2></div>
            <table className="ed-table c-6-13" style={{ marginTop: 0 }}>
              <tbody>
                {a.helps.map((h) => { const s = solutionByKey(h.key)!; return (
                  <tr key={h.key}>
                    <th scope="row"><Link href={`/platform/${h.key}`}>{s.name}</Link></th>
                    <td>{h.text}</td>
                    <td className={`st${s.live ? " live" : ""}`}>{s.live ? "Available" : "In development"}</td>
                  </tr>); })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="ed-sec tight">
          <div className="ed-wrap">
            <div className="ed-plan-strip">
              <div>
                <span className="ed-label">Suggested package</span>
                <h3 style={{ fontFamily: "var(--serif)", fontWeight: 400, fontSize: "1.6rem", margin: "8px 0 6px" }}>{plan.name}: {plan.tagline}</h3>
                <p className="ed-fine" style={{ margin: 0 }}>{plan.portals.map((k) => PORTALS.find((p) => p.key === k)!.name).join(", ")}. Monthly with no commitment, or yearly with 2 months free.</p>
              </div>
              <span className="price">{gbp(plan.pence)}<small>a listing per month</small></span>
              <Link className="ed-btn" href={`/signup?plan=${plan.key}`}>Choose {plan.name}</Link>
            </div>
          </div>
        </section>

        {more.length > 0 && (
          <section className="ed-sec">
            <div className="ed-wrap ed-index" style={{ gridTemplateColumns: "1fr" }}>
              <div>
                <h3>Also in {group.title}</h3>
                <ul>{more.map((x) => <li key={x.slug}><Link href={`/solutions/${x.slug}`}><b>{x.name}</b><span>{x.short}</span><i aria-hidden="true">→</i></Link></li>)}</ul>
              </div>
            </div>
          </section>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
