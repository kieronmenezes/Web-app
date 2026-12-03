"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PORTALS, portalForPath, type PortalKey } from "@/lib/portals";

const ICONS: Record<PortalKey, React.ReactNode> = {
  maintenance: <path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.6 2.6-2.4-.6-.6-2.4z" />,
  cleaning: <><path d="M9 3h6l-1 6h-4z" /><path d="M7 9h10l1 12H6z" /><path d="M10 13v4M14 13v4" /></>,
  connect: <><path d="M4 5h16v10H8l-4 4z" /><path d="M8 9h8M8 12h5" /></>,
  channels: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /><path d="M8 14h3M13 14h3M8 17h3" /></>,
};

/** Switch between TrustiHost portals: a rail on the right on wide screens, a tab bar at the bottom on phones. */
export default function PortalRail({ owner = false, only }: { owner?: boolean; only?: PortalKey }) {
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
      {PORTALS.filter((p) => !only || p.key === only).map((p) => (
        <Link key={p.key} href={p.href} className="rail-item" aria-current={p.key === current ? "page" : undefined} title={p.live ? p.name : `${p.name} (coming soon)`}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{ICONS[p.key]}</svg>
          <span>{p.short}</span>
          {!p.live && <em>Soon</em>}
        </Link>
      ))}
    </nav>
  );
}
