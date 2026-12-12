import type { Metadata } from "next";

export const metadata: Metadata = { title: "Landlord Portal · TrustiHost" };

export default function LandlordLayout({ children }: { children: React.ReactNode }) {
  return <div className="ll-theme">{children}</div>;
}
