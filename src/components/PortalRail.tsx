"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PORTALS, portalForPath, type PortalKey } from "@/lib/portals";

export const ICONS: Record<PortalKey, React.ReactNode> = {
  inbox: <><path d="M3.5 13 6 5.5h12l2.5 7.5v5a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z" /><path d="M3.5 13H8l1.5 2.5h5L16 13h4.5" /></>,
  maintenance: <path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4z" />,
  cleaning: <><path d="M9 3h6l-1 6h-4z" /><path d="M7 9h10l1 12H6z" /><path d="M10 13v4M14 13v4" /></>,
  connect: <><path d="M4 5h16v10H8l-4 4z" /><path d="M8 9h8M8 12h5" /></>,
  channels: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /><path d="M8 14h3M13 14h3M8 17h3" /></>,
  crm: <><circle cx="9" cy="8" r="3.2" /><circle cx="17" cy="9" r="2.6" /><path d="M3 20c.6-3.5 3-5.5 6-5.5s5.4 2 6 5.5M15 14.6c2.6.2 4.6 1.9 5.2 4.9" /></>,
  pricing: <><path d="M4 20v-3M8 20v-6M12 20v-5M16 20v-8M20 20V9" /><path d="m4 12 5-4 4 3 7-6M16 5h4v4" /></>,
  agent: <><rect x="5" y="7" width="14" height="11" rx="3" /><path d="M12 7V4M9.5 12h.01M14.5 12h.01M9.5 15h5M3 11v3M21 11v3" /></>,
  trustiai: <><path d="M12 3.5 13.8 9l5.7 1.8-5.7 1.8L12 18.5l-1.8-5.9L4.5 10.8 10.2 9z" /><path d="M19 3v3M17.5 4.5h3M5 17v3M3.5 18.5h3" /></>,
  finance: <><rect x="3.5" y="5.5" width="17" height="14" rx="2.5" /><path d="M3.5 9.5h17M15.5 14.5h2" /></>,
  contractors: <><path d="M4 18h16M5 18v-2a7 7 0 0 1 14 0v2" /><path d="M10 9.5V6.5h4v3" /></>,
  bills: <><path d="M6 3.5h12v17l-2.4-1.6-2.4 1.6-2.4-1.6-2.4 1.6L6 20.5z" /><path d="M9 8h6M9 11.5h6M9 15h3.5" /></>,
  best: <><path d="M4 19h16" /><path d="M5 15l4-4 3 3 7-7" /><path d="M15 7h4v4" /><circle cx="9" cy="11" r="1" /></>,
  va: <><path d="M4.5 13v-1a7.5 7.5 0 0 1 15 0v1" /><rect x="3.5" y="13" width="4" height="6" rx="1.5" /><rect x="16.5" y="13" width="4" height="6" rx="1.5" /><path d="M18.5 19c0 1.5-2 2.5-5 2.5" /></>,
  onboarding: <><path d="M4 11 12 4l8 7" /><path d="M6 10v10h12V10" /><path d="m9.5 15 2 2 3.5-3.5" /></>,
};

/** Switch between TrustiHost portals: a rail on the right on wide screens, a tab bar at the bottom on phones. */
export default function PortalRail({ owner = false, only, live = [] }: { owner?: boolean; only?: PortalKey; live?: PortalKey[] }) {
  const path = usePathname();
  const onOwner = path === "/owner" || path.startsWith("/owner/");
  const current = onOwner ? null : portalForPath(path).key;
  return (
    <nav className="rail" aria-label="TrustiHost portals">
      {owner && (
        <Link href="/owner" className="rail-item rail-owner" aria-current={onOwner ? "page" : undefined} title="Owner Portal: revenue, customers and demos">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h16M6 20v-6M10 20V9M14 20v-8M18 20V5" /></svg>
          <span>Owner</span>
        </Link>
      )}
      {PORTALS.filter((p) => !only || p.key === only).map((p) => ({ ...p, live: p.live || live.includes(p.key) })).map((p) => (
        <Link key={p.key} href={p.href} className="rail-item" aria-current={p.key === current ? "page" : undefined} title={p.live ? p.name : `${p.name} (coming soon)`}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{ICONS[p.key]}</svg>
          <span>{p.short}</span>
          {!p.live && <em>Soon</em>}
        </Link>
      ))}
    </nav>
  );
}
