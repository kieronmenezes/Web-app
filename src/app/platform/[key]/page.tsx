import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Header from "@/components/Header";
import SiteFooter from "@/components/SiteFooter";
import "../../site.css";
import { AUDIENCES, PLATFORM_GROUPS, SOLUTION_PLAN, SOLUTION_POINTS, solutionByKey } from "@/lib/site-menu";
import { PLANS, gbp } from "@/lib/plans";
import { PLATFORM_SEO, breadcrumbLd, ldJson } from "@/lib/seo";
import PlatformShowcase from "@/components/PlatformShowcase";

export const generateStaticParams = () => PLATFORM_GROUPS.flatMap((g) => g.keys).map((key) => ({ key }));
export async function generateMetadata({ params }: { params: Promise<{ key: string }> }): Promise<Metadata> {
  const s = solutionByKey((await params).key);
  if (!s) return {};
  const title = PLATFORM_SEO[s.key]?.title ?? `${s.name} for Short-Let & Holiday Let Hosts`;
  const description = `${s.text} Part of TrustiHost, the UK channel manager and property management software for short-let hosts.`;
  return {
    title, description, alternates: { canonical: `/platform/${s.key}` }, openGraph: { title: `${title} | TrustiHost`, description, url: `/platform/${s.key}` },
    // Tools still being built have short pages; keep them out of Google until they launch so they don't weigh down the site.
    ...(s.live ? {} : { robots: { index: false, follow: true } }),
  };
}

export default async function PlatformPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const s = solutionByKey(key);
  if (!s) notFound();
  const group = PLATFORM_GROUPS.find((g) => g.keys.includes(key));
  if (!group) notFound(); // tools not on the menu (not built yet) have no page
  const plan = PLANS.find((p) => p.key === SOLUTION_PLAN[key]);
  const related = group.keys.filter((k) => k !== key).map((k) => solutionByKey(k)!);
  const forWho = AUDIENCES.filter((a) => a.helps.some((h) => h.key === key)).slice(0, 4);
  const ld = breadcrumbLd([["Home", "/"], ["Platform", "/#solutions"], [s.name, `/platform/${key}`]]);
  return (
    <div className="site ed">
      <a className="ed-skip" href="#main">Skip to content</a>
      <Header site />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(ld) }} />
      <main id="main">
        <header className="ed-page-head">
          <div className="ed-wrap">
            <nav className="ed-crumbs" aria-label="Breadcrumb"><Link href="/">TrustiHost</Link><span aria-hidden="true">/</span><Link href="/#solutions">Platform</Link><span aria-hidden="true">/</span><span>{group.title}</span></nav>
            <p className="ed-label" style={{ marginBottom: 18 }}>{s.name} · {s.live ? "Available now" : "In development"}</p>
            <h1>{PLATFORM_SEO[key]?.h1 ?? s.name}</h1>
            <p className="ed-lede">{s.text}</p>
            <div className="ed-actions">
              <Link className="ed-btn" href="/#pricing">{s.live ? "Get started" : "See packages"}</Link>
              <Link className="ed-link" href="/#demo">Book a demo</Link>
            </div>
          </div>
        </header>

        <PlatformShowcase k={key} name={s.name} />

        <section className="ed-sec">
          <div className="ed-wrap ed-grid">
            <div className="c-1-5"><h2 style={{ fontSize: "clamp(1.7rem, 3vw, 2.4rem)" }}>{s.live ? "How it works" : "What it will do"}</h2></div>
            <ol className="ed-steps c-6-13">{(SOLUTION_POINTS[key] ?? []).map((t) => <li key={t}>{t}</li>)}</ol>
          </div>
        </section>

        <section className="ed-sec tight">
          <div className="ed-wrap">
            <div className="ed-plan-strip">
              <div>
                <span className="ed-label">{plan ? "Included in" : "When it's ready"}</span>
                <h3 style={{ fontFamily: "var(--serif)", fontWeight: 400, fontSize: "1.6rem", margin: "8px 0 6px" }}>{plan ? `${plan.name}${plan.key !== "complete" ? " and above" : ""}` : "Every package, at no extra cost"}</h3>
                <p className="ed-fine" style={{ margin: 0 }}>{plan ? `Monthly with no commitment, or yearly with 2 months free.${plan.buyable ? "" : " Opening soon: join the waitlist."}` : "New tools are added to your package when they launch. Your price stays the same."}</p>
              </div>
              {plan && <span className="price">{gbp(plan.pence)}<small>a listing per month</small></span>}
              <Link className="ed-btn ghost" href="/#pricing">Compare packages</Link>
            </div>
          </div>
        </section>

        <section className="ed-sec">
          <div className="ed-wrap ed-index" style={{ gridTemplateColumns: forWho.length ? undefined : "1fr" }}>
            {forWho.length > 0 && (
              <div>
                <h3>Used most by</h3>
                <ul>{forWho.map((a) => <li key={a.slug}><Link href={`/solutions/${a.slug}`}><b>{a.name}</b><span>{a.short}</span><i aria-hidden="true">→</i></Link></li>)}</ul>
              </div>
            )}
            <div style={{ gridColumn: forWho.length ? "span 2" : undefined }}>
              <h3>Also in {group.title}</h3>
              <ul>{related.map((r) => <li key={r.key}><Link href={`/platform/${r.key}`}><b>{r.name}{!r.live && <small className="ed-mono" style={{ fontSize: ".72rem", color: "var(--ink-3)", marginLeft: 10 }}>IN DEVELOPMENT</small>}</b><span>{r.text}</span><i aria-hidden="true">→</i></Link></li>)}</ul>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
