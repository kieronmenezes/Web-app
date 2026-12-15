"use client";
import Link from "next/link";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { portalForPath } from "@/lib/portals";
import { AUDIENCES, AUDIENCE_GROUPS, PLATFORM_GROUPS, solutionByKey } from "@/lib/site-menu";

type Menu = "platform" | "solutions";
const Ico = ({ children }: { children: React.ReactNode }) => (
  <span className="mega-ico"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg></span>
);

function MegaPanel({ menu, close }: { menu: Menu; close: () => void }) {
  return (
    <div className="mega" id={`mega-${menu}`} role="region" aria-label={menu === "platform" ? "Platform" : "Solutions"}>
      <div className="mega-in">
        {menu === "platform" ? PLATFORM_GROUPS.map((g) => (
          <div className="mega-col" key={g.title}>
            <span className="mega-head">{g.title}</span>
            {g.keys.map((k) => { const x = solutionByKey(k)!; return (
              <Link key={k} href={`/platform/${k}`} className="mega-item" onClick={close}>
                <Ico>{x.icon}</Ico>
                <span><b>{x.name}{!x.live && <em className="mega-soon">Soon</em>}</b><small>{x.text}</small></span>
              </Link>); })}
            {g.keys.length < 5 && (
              <div className="mega-promo">
                <b>Every live tool, one price</b>
                <small>Pay per listing. Monthly with no commitment, or yearly and save.</small>
                <Link href="/#pricing" className="btn lux-cta small" onClick={close}>See packages</Link>
              </div>
            )}
          </div>
        )) : AUDIENCE_GROUPS.map((g) => (
          <div className="mega-col" key={g.key}>
            <span className="mega-head">{g.title}</span>
            {AUDIENCES.filter((a) => a.group === g.key).map((a) => (
              <Link key={a.slug} href={`/solutions/${a.slug}`} className="mega-item" onClick={close}>
                <Ico>{a.icon}</Ico>
                <span><b>{a.name}</b><small>{a.short}</small></span>
              </Link>
            ))}
            {g.key === AUDIENCE_GROUPS[0].key && (
              <div className="mega-promo">
                <b>Not sure which fits?</b>
                <small>Book a 30-minute demo and we&apos;ll set it up with your own listings.</small>
                <Link href="/#demo" className="btn lux-cta small" onClick={close}>Book a demo</Link>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mega-foot">
        <Link href={menu === "platform" ? "/#solutions" : "/#pricing"} onClick={close}>{menu === "platform" ? "All tools at a glance" : "Compare packages"} <span aria-hidden="true">→</span></Link>
      </div>
    </div>
  );
}

/** The site menu on phones: everything in one list, big enough to tap. */
function PhoneMenu({ close }: { close: () => void }) {
  return (
    <nav className="pm" id="phone-menu" aria-label="Site">
      <div className="pm-in">
        <span className="pm-head">Platform</span>
        <div className="pm-grid">
          {PLATFORM_GROUPS.flatMap((g) => g.keys).map((k) => { const x = solutionByKey(k)!; return x.live ? (
            <Link key={k} href={`/platform/${k}`} onClick={close}><Ico>{x.icon}</Ico>{x.name}</Link>) : null; })}
        </div>
        <span className="pm-head">Who it&apos;s for</span>
        <div className="pm-list">
          {AUDIENCES.slice(0, 6).map((a) => <Link key={a.slug} href={`/solutions/${a.slug}`} onClick={close}>{a.name}<span aria-hidden="true">→</span></Link>)}
        </div>
        <div className="pm-list pm-main">
          <Link href="/#pricing" onClick={close}>Pricing<span aria-hidden="true">→</span></Link>
          <Link href="/blog" onClick={close}>Guides<span aria-hidden="true">→</span></Link>
          <Link href="/home" onClick={close}>Sign in<span aria-hidden="true">→</span></Link>
        </div>
        <div className="pm-cta">
          <Link href="/signup" className="ed-btn" onClick={close}>Get started</Link>
          <Link href="/#demo" className="ed-btn ghost" onClick={close}>Book a demo</Link>
        </div>
      </div>
    </nav>
  );
}

export default function Header({ staff, onSignOut, site }: { staff?: { name: string; is_admin: boolean; is_owner?: boolean; cleaning_only?: boolean; maintenance_only?: boolean; is_cleaner?: boolean } | null; onSignOut?: () => void; site?: boolean }) {
  const path = usePathname();
  const portal = portalForPath(path);
  const [open, setOpen] = useState<Menu | null>(null);
  const [phone, setPhone] = useState(false); // the phone menu
  useEffect(() => { setPhone(false); }, [path]);
  useEffect(() => {
    if (!phone) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setPhone(false); };
    document.addEventListener("keydown", key); document.documentElement.classList.add("menu-open");
    return () => { document.removeEventListener("keydown", key); document.documentElement.classList.remove("menu-open"); };
  }, [phone]);
  const ref = useRef<HTMLElement>(null);
  const hover = useRef(false);
  useEffect(() => { hover.current = window.matchMedia?.("(hover: hover) and (pointer: fine)").matches ?? false; }, []);
  useEffect(() => { setOpen(null); }, [path]);
  // Publish the header's height so the portal switcher always starts just below it, even when the header wraps.
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const set = () => document.documentElement.style.setProperty("--top-h", `${Math.round(el.getBoundingClientRect().height)}px`);
    set();
    const ro = new ResizeObserver(set); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // On the website, the bar is see-through over the top of the page and turns solid once you scroll.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (!site) return;
    const on = () => setScrolled(window.scrollY > 12);
    on(); window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, [site]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(null); };
    document.addEventListener("keydown", key); document.addEventListener("pointerdown", down);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", down); };
  }, [open]);
  const drop = (m: Menu, label: string) => (
    <button type="button" className="nav-drop" aria-expanded={open === m} aria-controls={`mega-${m}`}
      onClick={() => setOpen(open === m ? null : m)} onMouseEnter={() => { if (hover.current) setOpen(m); }}>
      {label}<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
    </button>
  );
  const nav = staff?.cleaning_only ? [["/cleaning", "My cleans"], ["/cleaning/account", "My account"]] : staff ? [
    ...(portal.key === "maintenance" ? [["/staff", "Queue"], ["/staff/guest", "Guest view"]] : []),
    ["/staff/properties", "Listings"], ["/staff/team", "Team"],
    ["/staff/settings", "Settings"],
    ...(staff.is_admin && !staff.is_owner ? [["/staff/billing", "Billing"]] : []),
    ...(staff.is_admin && staff.is_owner ? [["/owner", "Owner"]] : []),
  ] : [];
  return (
    <header className={`top${site && (scrolled || open || phone) ? " solid" : ""}`} ref={ref} onMouseLeave={() => { if (hover.current) setOpen(null); }}>
      <div className="top-in">
        <Link className="brand" href={staff?.cleaning_only ? "/cleaning" : staff ? (staff.maintenance_only || (staff.is_cleaner && !staff.is_admin) ? "/staff" : "/home") : site ? "/" : "/report"}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={site ? "/logo-ink.png" : "/logo-onbrand.png"} alt="TrustiHost" width={166} height={30} />
          {!site && staff && <small>{path.startsWith("/owner") ? "Owner Portal" : portal.name}</small>}
        </Link>
        {nav.length > 0 && (
          <nav className="nav" aria-label="Portal">
            {nav.map(([href, label]) => <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>{label}</Link>)}
          </nav>
        )}
        {site && (
          <nav className="nav" aria-label="Site">
            {drop("platform", "Platform")}
            {drop("solutions", "Solutions")}
            <Link href="/#pricing">Pricing</Link>
            <Link href="/blog">Blog</Link>
            <Link href="/home">Sign in</Link>
            <Link href="/#demo" className="nav-demo">Book a demo</Link>
          </nav>
        )}
        {site && <Link href="/#demo" className="top-demo">Book a demo</Link>}
        {site && <Link href="/signup" className="top-start">Get started</Link>}
        {site && <button type="button" className="top-burger" aria-expanded={phone} aria-controls="phone-menu" aria-label={phone ? "Close menu" : "Open menu"} onClick={() => setPhone(!phone)}>
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">{phone ? <path d="M6 6l12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}</svg>
        </button>}
        {staff && onSignOut && <button className="btn small" onClick={onSignOut}>Sign out</button>}
      </div>
      {/* Drawn straight onto the page (not inside the header): a blurred or see-through header would otherwise trap the
          full-screen menu inside its own height, leaving a thin strip that can't scroll. */}
      {site && phone && typeof document !== "undefined" && createPortal(<div className="ed pm-root"><PhoneMenu close={() => setPhone(false)} /></div>, document.body)}
      {site && open && <><div className="mega-scrim" onClick={() => setOpen(null)} /><MegaPanel menu={open} close={() => setOpen(null)} /></>}
    </header>
  );
}
