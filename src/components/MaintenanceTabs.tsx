"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** Sections of the Maintenance portal, shown along the top of each of its pages. */
export const MAINTENANCE_TABS: [string, string][] = [
  ["/staff", "Team queue"],
  ["/staff/guest", "Guest maintenance view"],
  ["/staff/properties", "Properties & QR codes"],
];

export default function MaintenanceTabs() {
  const path = usePathname();
  return (
    <nav className="m-tabs" aria-label="Maintenance sections">
      {MAINTENANCE_TABS.map(([href, label]) => <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>{label}</Link>)}
    </nav>
  );
}
