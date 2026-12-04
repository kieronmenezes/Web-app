import type { MetadataRoute } from "next";

/**
 * Makes TrustiHost installable ("Add to Home Screen"). On iPhone, web push only works once the site has been
 * added to the Home Screen and opened from there, and Safari only allows that for sites with this file.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/app",
    name: "TrustiHost",
    short_name: "TrustiHost",
    description: "Messages, cleans and maintenance for your holiday lets.",
    start_url: "/app?home=1",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: "#0b2a17",
    icons: [
      { src: "/pwa/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
