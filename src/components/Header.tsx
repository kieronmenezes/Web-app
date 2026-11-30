"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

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
        <button key={t} aria-pressed={theme === t} onClick={() => pick(t)} title={t === "auto" ? "Match my device" : `${t[0].toUpperCase()}${t.slice(1)} mode`}>
          {t === "auto" ? "Auto" : t === "light" ? "Light" : "Dark"}
        </button>
      ))}
    </div>
  );
}

const Wrench = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
  </svg>
);

export default function Header({ staff, onSignOut }: { staff?: { name: string; is_admin: boolean } | null; onSignOut?: () => void }) {
  const path = usePathname();
  const nav = staff ? [["/staff", "Queue"], ["/staff/properties", "Properties"], ["/staff/team", "Team"]] : [];
  return (
    <header className="top">
      <div className="top-in">
        <Link className="brand" href={staff ? "/staff" : "/"}>
          <span className="mark"><Wrench /></span>
          <span className="brand-t"><b>TrustiHost</b><small>Maintenance Portal</small></span>
        </Link>
        {nav.length > 0 && (
          <nav className="nav" aria-label="Portal">
            {nav.map(([href, label]) => <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>{label}</Link>)}
          </nav>
        )}
        <ThemeSwitch />
        {staff && onSignOut && <button className="btn small" onClick={onSignOut}>Sign out</button>}
      </div>
    </header>
  );
}
