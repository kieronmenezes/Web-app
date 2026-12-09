import Link from "next/link";

/**
 * The sign-in and sign-up screens: dark, glassy and calm, with a slow glow behind.
 * Anything inside (forms built from .panel / .field / .btn) picks up the look from the .au styles.
 */
export type Pitch = { chip: string; title: string; glow: string; feats: [string, string][] };
const HOSTS: Pitch = {
  chip: "Property operations, in one place", title: "Every stay, every guest, every job.", glow: "One calm dashboard.",
  feats: [["Channel manager", "Airbnb, Booking.com, Vrbo and direct, all synced"], ["Unified inbox", "Every guest message, answered in one place"],
    ["Cleaning & maintenance", "Jobs assigned, tracked and photographed"], ["Bills & landlords", "Paid, due and statements, without the spreadsheets"]],
};

export default function AuthShell({ children, alt, pitch = HOSTS, foot = "Protected with email verification · Your data stays private" }:
  { children: React.ReactNode; alt?: { href: string; text: string; cta: string }; pitch?: Pitch | false; foot?: string }) {
  return (
    <div className="au">
      <div className="au-bg" aria-hidden="true"><i className="au-orb a" /><i className="au-orb b" /><i className="au-orb c" /><i className="au-grid" /></div>
      <header className="au-top">
        <Link href="/" className="au-logo" aria-label="TrustiHost home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-dark.png" alt="TrustiHost" width={150} height={27} />
        </Link>
        {alt && <span className="au-alt"><span className="au-alt-q">{alt.text}</span> <Link href={alt.href}>{alt.cta}</Link></span>}
      </header>
      <div className={`au-main${pitch ? "" : " solo"}`}>
        {pitch && (
          <section className="au-pitch" aria-label="About TrustiHost">
            <span className="au-chip"><i aria-hidden="true" />{pitch.chip}</span>
            <h2>{pitch.title} <span>{pitch.glow}</span></h2>
            <ul className="au-feats">{pitch.feats.map(([b, t]) => <li key={b}><b>{b}</b><span>{t}</span></li>)}</ul>
          </section>
        )}
        <div className="au-card">{children}</div>
      </div>
      <footer className="au-foot"><span className="au-lock" aria-hidden="true" />{foot}</footer>
    </div>
  );
}
