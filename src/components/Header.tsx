"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { portalForPath } from "@/lib/portals";
import { AUDIENCES, AUDIENCE_GROUPS, PLATFORM_GROUPS, solutionByKey } from "@/lib/site-menu";
import { TRIAL_DAYS } from "@/lib/plans";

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
                <b>Try every live tool free</b>
                <small>{TRIAL_DAYS}-day free trial. Monthly with no commitment, or yearly and save.</small>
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
          </div>
        ))}
      </div>
      <div className="mega-foot">
        <Link href={menu === "platform" ? "/#solutions" : "/#pricing"} onClick={close}>{menu === "platform" ? "All tools at a glance" : "Compare packages"} <span aria-hidden="true">→</span></Link>
      </div>
    </div>
  );
}

type Theme = "auto" | "light" | "dark";

function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>("auto");
  useEffect(() => {
    try { const t = localStorage.getItem("th_theme"); if (t === "light" || t === "dark") setTheme(t); } catch {}
  }, []);
  const pick = (t: Theme) => {
    setTheme(t);
    try { localStorage.setItem("th_theme", t); } catch {}
    if (t === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", t);
  };
  return (
    <div className="seg" role="group" aria-label="Colour mode">
      {(["auto", "light", "dark"] as const).map((t) => (
        <button key={t} aria-pressed={theme === t} onClick={() => pick(t)} aria-label={t === "auto" ? "Match my device" : `${t[0].toUpperCase()}${t.slice(1)} mode`} title={t === "auto" ? "Match my device" : `${t[0].toUpperCase()}${t.slice(1)} mode`}>
          <span className="t-full">{t === "auto" ? "Auto" : t === "light" ? "Light" : "Dark"}</span>
          <svg className="t-icon" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            {t === "auto" ? <><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" /></>
              : t === "light" ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
              : <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />}
          </svg>
        </button>
      ))}
    </div>
  );
}

export default function Header({ staff, onSignOut, site }: { staff?: { name: string; is_admin: boolean; is_owner?: boolean } | null; onSignOut?: () => void; site?: boolean }) {
  const path = usePathname();
  const portal = portalForPath(path);
  const [open, setOpen] = useState<Menu | null>(null);
  const ref = useRef<HTMLElement>(null);
  const hover = useRef(false);
  useEffect(() => { hover.current = window.matchMedia?.("(hover: hover) and (pointer: fine)").matches ?? false; }, []);
  useEffect(() => { setOpen(null); }, [path]);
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
  const nav = staff ? [
    ...(portal.key === "maintenance" ? [["/staff", "Queue"]] : []),
    ["/staff/properties", "Properties"], ["/staff/team", "Team"],
    ["/staff/settings", "Settings"],
    ...(staff.is_admin && !staff.is_owner ? [["/staff/billing", "Billing"]] : []),
    ...(staff.is_admin && staff.is_owner ? [["/owner", "Hosts"]] : []),
  ] : [];
  return (
    <header className="top" ref={ref} onMouseLeave={() => { if (hover.current) setOpen(null); }}>
      <div className="top-in">
        <Link className="brand" href={staff ? "/staff" : site ? "/" : "/report"}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-dark.png" alt="TrustiHost" width={166} height={30} />
          {!site && <small>{staff ? portal.name : "Maintenance Portal"}</small>}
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
            <Link href="/report">Report a problem</Link>
            <Link href="/staff">Sign in</Link>
          </nav>
        )}
        <ThemeSwitch />
        {staff && onSignOut && <button className="btn small" onClick={onSignOut}>Sign out</button>}
      </div>
      {site && open && <><div className="mega-scrim" onClick={() => setOpen(null)} /><MegaPanel menu={open} close={() => setOpen(null)} /></>}
    </header>
  );
}
