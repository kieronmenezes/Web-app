import Link from "next/link";

/**
 * The sign-in and sign-up screens: dark, glassy and calm, with a slow glow behind.
 * Anything inside (forms built from .panel / .field / .btn) picks up the look from the .au styles.
 */
export default function AuthShell({ children, alt, pitch = true }: { children: React.ReactNode; alt?: { href: string; text: string; cta: string }; pitch?: boolean }) {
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
            <span className="au-chip"><i aria-hidden="true" />Property operations, in one place</span>
            <h2>Every stay, every guest, every job. <span>One calm dashboard.</span></h2>
            <ul className="au-feats">
              <li><b>Channel manager</b><span>Airbnb, Booking.com, Vrbo and direct, all synced</span></li>
              <li><b>Unified inbox</b><span>Every guest message, answered in one place</span></li>
              <li><b>Cleaning &amp; maintenance</b><span>Jobs assigned, tracked and photographed</span></li>
              <li><b>Bills &amp; landlords</b><span>Paid, due and statements, without the spreadsheets</span></li>
            </ul>
          </section>
        )}
        <div className="au-card">{children}</div>
      </div>
      <footer className="au-foot"><span className="au-lock" aria-hidden="true" />Protected with email verification · Your data stays private</footer>
    </div>
  );
}
