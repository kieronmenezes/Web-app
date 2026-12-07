import type { Metadata, Viewport } from "next";
import "./globals.css";
import StaleReload from "@/components/StaleReload";

export const metadata: Metadata = {
  title: "TrustiHost Maintenance Portal",
  description: "Report a maintenance issue at your TrustiHost stay and get help fast.",
  // When added to an iPhone Home Screen, open full screen like an app (needed for notifications on iPhone).
  appleWebApp: { capable: true, title: "TrustiHost", statusBarStyle: "default" },
  other: { "apple-mobile-web-app-capable": "yes" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#0b2a17" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800;900&family=JetBrains+Mono:wght@500&display=swap" />
      </head>
      <body><StaleReload />{children}</body>
    </html>
  );
}
