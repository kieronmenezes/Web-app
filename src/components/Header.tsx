"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { portalForPath } from "@/lib/portals";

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
  const nav = staff ? [
    ...(portal.key === "maintenance" ? [["/staff", "Queue"]] : []),
    ["/staff/properties", "Properties"], ["/staff/team", "Team"],
    ["/staff/settings", "Settings"],
    ...(staff.is_admin && !staff.is_owner ? [["/staff/billing", "Billing"]] : []),
    ...(staff.is_admin && staff.is_owner ? [["/owner", "Hosts"]] : []),
  ] : [];
  return (
    <header className="top">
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
            <Link href="/#solutions">Solutions</Link>
            <Link href="/#pricing">Pricing</Link>
            <Link href="/report">Report a problem</Link>
            <Link href="/staff">Sign in</Link>
          </nav>
        )}
        <ThemeSwitch />
        {staff && onSignOut && <button className="btn small" onClick={onSignOut}>Sign out</button>}
      </div>
    </header>
  );
}
