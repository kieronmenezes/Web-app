import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Header from "@/components/Header";
import { SOLUTIONS } from "@/lib/solutions";
import { AUDIENCES, PLATFORM_GROUPS, SOLUTION_PLAN, SOLUTION_POINTS, solutionByKey } from "@/lib/site-menu";
import { PLANS, gbp } from "@/lib/plans";

export const generateStaticParams = () => SOLUTIONS.map((s) => ({ key: s.key }));
export async function generateMetadata({ params }: { params: Promise<{ key: string }> }): Promise<Metadata> {
  const s = solutionByKey((await params).key);
  if (!s) return {};
  const title = `${s.name} for Short-Let & Holiday Let Hosts`;
  const description = `${s.text} Part of TrustiHost, the UK channel manager and property management software for short-let hosts.`;
  return { title, description, alternates: { canonical: `/platform/${s.key}` }, openGraph: { title: `${title} | TrustiHost`, description, url: `/platform/${s.key}` } };
}

const Svg = ({ children, size = 24 }: { children: React.ReactNode; size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
);
const Tick = () => <Svg size={20}><path d="m5 12.5 4.5 4.5L19 7.5" /></Svg>;

export default async function PlatformPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const s = solutionByKey(key);
  if (!s) notFound();
  const group = PLATFORM_GROUPS.find((g) => g.keys.includes(key))!;
  const plan = PLANS.find((p) => p.key === SOLUTION_PLAN[key]);
  const related = group.keys.filter((k) => k !== key).map((k) => solutionByKey(k)!);
  const forWho = AUDIENCES.filter((a) => a.helps.some((h) => h.key === key)).slice(0, 4);
  return (
    <div className="site ax-site ax-sub">
      <Header site />
      <main className="wrap">
        <div className="col" style={{ maxWidth: 1040, gap: 28 }}>
          <section className="lux-hero feat-hero">
            <div className="feat-ico"><Svg size={32}>{s.icon}</Svg></div>
            <span className="lux-eyebrow">{group.title} · {s.live ? "Live now" : "Coming soon"}</span>
            <h1>{s.name}</h1>
            <p>{s.text}</p>
            <div className="row" style={{ gap: 12 }}>
              <Link className="btn lux-cta" href="/#pricing">{s.live ? "Get started" : "See packages"}</Link>
              <Link className="btn lux-ghost" href="/#demo">Book a free demo</Link>
            </div>
          </section>

          <section className="lux-section">
            <div className="lux-head"><span className="lux-kicker">What it does</span><h2>{s.live ? `How ${s.name} works` : `What ${s.name} will do`}</h2></div>
            <div className="feat-points">
              {(SOLUTION_POINTS[key] ?? []).map((t) => <div key={t} className="feat-point"><Tick /><span>{t}</span></div>)}
            </div>
          </section>

          <section className="feat-plan">
            <div className="grow" style={{ minWidth: 220 }}>
              <span className="lux-kicker">{plan ? "Included in" : "When it's ready"}</span>
              <h3 style={{ color: "var(--site-ink)", marginTop: 4 }}>{plan ? `${plan.name}${plan.key !== "complete" ? " and above" : ""}` : "Included in your package at no extra cost"}</h3>
              <p style={{ color: "var(--site-muted)" }}>{plan ? `From ${gbp(plan.pence)} per listing a month, or save with yearly billing.${plan.buyable ? "" : " Opening soon: join the waitlist."}` : "Sign up now and new tools join your package as soon as they're released. Your price is locked in."}</p>
            </div>
            {plan && <span className="price">{gbp(plan.pence)}<small style={{ fontSize: ".9rem", fontWeight: 700, color: "var(--site-muted)" }}> /listing/mo</small></span>}
            <Link className="btn lux-cta" href="/#pricing">Compare packages</Link>
          </section>

          {forWho.length > 0 && (
            <section className="lux-section">
              <div className="lux-head"><span className="lux-kicker">Who it&apos;s for</span><h2>Popular with</h2></div>
              <div className="lux-tools">
                {forWho.map((a) => (
                  <Link key={a.slug} href={`/solutions/${a.slug}`} className="lux-tool">
                    <span className="lux-icon"><Svg>{a.icon}</Svg></span><b>{a.name}</b><span className="lux-tool-text">{a.short}</span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          <section className="lux-section">
            <div className="lux-head"><span className="lux-kicker">{group.title}</span><h2>Works well with</h2></div>
            <div className="lux-tools">
              {related.map((r) => (
                <Link key={r.key} href={`/platform/${r.key}`} className="lux-tool">
                  <div className="row" style={{ justifyContent: "space-between" }}><span className="lux-icon"><Svg>{r.icon}</Svg></span><span className={`lux-badge${r.live ? " live" : ""}`}>{r.live ? "Live" : "Soon"}</span></div>
                  <b>{r.name}</b><span className="lux-tool-text">{r.text}</span>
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
