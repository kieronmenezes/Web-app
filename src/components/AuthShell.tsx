import Link from "next/link";

/**
 * The sign-in and sign-up screens, in the website's style: a white form beside a plain forest-green panel.
 * Anything inside (forms built from .panel / .field / .btn) picks up the look from the .au styles.
 */
export type Pitch = { chip: string; title: string; glow: string; feats: [string, string][] };
const HOSTS: Pitch = {
  chip: "TrustiHost for hosts", title: "Bookings, cleans and repairs for every property.", glow: "In one place.",
  feats: [["Calendar", "Airbnb, Booking.com and Vrbo bookings on one timeline, with dates closed everywhere else"],
    ["Cleaning", "A job for every check-out, with the checklist on your cleaner's phone"],
    ["Maintenance", "Guest reports go straight to your team by text"],
    ["Bills and landlords", "What's paid, what's due and a statement for each owner"]],
};

export default function AuthShell({ children, alt, pitch = HOSTS, foot = "Protected with email verification · Your data stays private" }:
  { children: React.ReactNode; alt?: { href: string; text: string; cta: string }; pitch?: Pitch | false; foot?: string }) {
  return (
    <div className="au">
      <header className="au-top">
        <Link href="/" className="au-logo" aria-label="TrustiHost home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-ink.png" alt="TrustiHost" width={150} height={27} />
        </Link>
        {alt && <span className="au-alt"><span className="au-alt-q">{alt.text}</span> <Link href={alt.href}>{alt.cta}</Link></span>}
      </header>
      <div className={`au-main${pitch ? "" : " solo"}`}>
        <div className="au-card">{children}</div>
        {pitch && (
          <section className="au-pitch mesh" aria-label="About TrustiHost">
            <span className="au-chip">{pitch.chip}</span>
            <h2>{pitch.title} <span>{pitch.glow}</span></h2>
            <ul className="au-feats">{pitch.feats.map(([b, t]) => <li key={b}><b>{b}</b><span>{t}</span></li>)}</ul>
          </section>
        )}
      </div>
      <footer className="au-foot"><span className="au-lock" aria-hidden="true" />{foot}</footer>
    </div>
  );
}
