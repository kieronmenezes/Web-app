import type { Metadata, Viewport } from "next";
import "./globals.css";
import StaleReload from "@/components/StaleReload";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, siteUrl } from "@/lib/seo";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: SITE_TITLE, template: "%s | TrustiHost" },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  openGraph: { type: "website", siteName: SITE_NAME, locale: "en_GB", title: SITE_TITLE, description: SITE_DESCRIPTION },
  twitter: { card: "summary_large_image", title: SITE_TITLE, description: SITE_DESCRIPTION },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 } },
  // Proves ownership in Google Search Console and Bing Webmaster Tools (the codes go in Vercel, see SEO notes).
  verification: {
    ...(process.env.GOOGLE_SITE_VERIFICATION ? { google: process.env.GOOGLE_SITE_VERIFICATION } : {}),
    ...(process.env.BING_SITE_VERIFICATION ? { other: { "msvalidate.01": process.env.BING_SITE_VERIFICATION } } : {}),
  },
  // When added to an iPhone Home Screen, open full screen like an app (needed for notifications on iPhone).
  appleWebApp: { capable: true, title: "TrustiHost", statusBarStyle: "default" },
  other: { "apple-mobile-web-app-capable": "yes" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#6a3fd2" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB" data-theme="light">
      <head>
        {/* Inside the iPhone app: mark the page before it draws, so loading screens show the TrustiHost brand. */}
        <script dangerouslySetInnerHTML={{ __html: `try{if(/TrustiHostApp/.test(navigator.userAgent)){var d=document;d.documentElement.classList.add("th-native");var m=d.querySelector('meta[name=viewport]');if(m)m.setAttribute("content","width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover");var no=function(e){e.preventDefault()};["gesturestart","gesturechange","gestureend"].forEach(function(t){d.addEventListener(t,no,{passive:false})});d.addEventListener("touchmove",function(e){if(e.touches&&e.touches.length>1)e.preventDefault()},{passive:false})}}catch(e){}` }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800;900&family=Sora:wght@400;600;700&family=JetBrains+Mono:wght@500&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" />
      </head>
      <body><StaleReload />{children}</body>
    </html>
  );
}
