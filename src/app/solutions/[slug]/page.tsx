import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Header from "@/components/Header";
import { AUDIENCES, AUDIENCE_GROUPS, audienceBySlug, solutionByKey } from "@/lib/site-menu";
import { PLANS, gbp } from "@/lib/plans";
import { PORTALS } from "@/lib/portals";

export const generateStaticParams = () => AUDIENCES.map((a) => ({ slug: a.slug }));
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const a = audienceBySlug((await params).slug);
  if (!a) return {};
  const title = `Property Management Software for ${a.name}`;
  return { title, description: a.intro, alternates: { canonical: `/solutions/${a.slug}` }, openGraph: { title: `${title} | TrustiHost`, description: a.intro, url: `/solutions/${a.slug}` } };
}

const Svg = ({ children, size = 24 }: { children: React.ReactNode; size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
);

export default async function SolutionPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const a = audienceBySlug(slug);
  if (!a) notFound();
  const plan = PLANS.find((p) => p.key === a.plan)!;
  const group = AUDIENCE_GROUPS.find((g) => g.key === a.group)!;
  const more = AUDIENCES.filter((x) => x.group === a.group && x.slug !== a.slug);
  return (
    <div className="site ax-site ax-sub">
      <Header site />
      <main className="wrap">
        <div className="col" style={{ maxWidth: 1040, gap: 28 }}>
          <section className="lux-hero feat-hero">
            <div className="feat-ico"><Svg size={32}>{a.icon}</Svg></div>
            <span className="lux-eyebrow">TrustiHost for {a.name.toLowerCase()}</span>
            <h1>{a.title}</h1>
            <p>{a.intro}</p>
            <div className="row" style={{ gap: 12 }}>
              <Link className="btn lux-cta" href={`/signup?plan=${plan.key}`}>Get started</Link>
              <Link className="btn lux-ghost" href="/#demo">Book a free demo</Link>
            </div>
          </section>

          <section className="lux-section">
            <div className="lux-head"><span className="lux-kicker">How TrustiHost helps</span><h2>The tools that make the difference</h2></div>
            <div className="lux-tools">
              {a.helps.map((h) => { const s = solutionByKey(h.key)!; return (
                <Link key={h.key} href={`/platform/${h.key}`} className="lux-tool">
                  <div className="row" style={{ justifyContent: "space-between" }}><span className="lux-icon"><Svg>{s.icon}</Svg></span><span className={`lux-badge${s.live ? " live" : ""}`}>{s.live ? "Live" : "Soon"}</span></div>
                  <b>{s.name}</b><span className="lux-tool-text">{h.text}</span>
                </Link>); })}
            </div>
          </section>

          <section className="feat-plan">
            <div className="grow" style={{ minWidth: 220 }}>
              <span className="lux-kicker">We recommend</span>
              <h3 style={{ color: "var(--site-ink)", marginTop: 4 }}>{plan.name}: {plan.tagline}</h3>
              <p style={{ color: "var(--site-muted)" }}>{plan.portals.map((k) => PORTALS.find((p) => p.key === k)!.name).join(", ")}. Monthly with no commitment, or yearly and save.</p>
            </div>
            <span className="price">{gbp(plan.pence)}<small style={{ fontSize: ".9rem", fontWeight: 700, color: "var(--site-muted)" }}> /listing/mo</small></span>
            <Link className="btn lux-cta" href={`/signup?plan=${plan.key}`}>Get started with {plan.name}</Link>
          </section>

          <section className="lux-section">
            <div className="lux-head"><span className="lux-kicker">{group.title}</span><h2>Also see</h2></div>
            <div className="lux-tools">
              {more.map((x) => (
                <Link key={x.slug} href={`/solutions/${x.slug}`} className="lux-tool">
                  <span className="lux-icon"><Svg>{x.icon}</Svg></span><b>{x.name}</b><span className="lux-tool-text">{x.short}</span>
                </Link>
              ))}
            </div>
          </section>

          <footer className="lux-foot">
            <span>© {new Date().getFullYear()} TrustiHost</span>
            <Link href="/">Home</Link>
            <Link href="/staff">Sign in</Link>
          </footer>
        </div>
      </main>
    </div>
  );
}
