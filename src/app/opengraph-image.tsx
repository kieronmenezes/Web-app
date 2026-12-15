import { ImageResponse } from "next/og";
import { PLANS, gbp } from "@/lib/plans";

/** The picture shown when someone shares a TrustiHost link (WhatsApp, LinkedIn, Facebook, X, iMessage). */
export const alt = "TrustiHost: channel manager and property management software for short-let hosts";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72,
        background: "linear-gradient(125deg, #7a4dd8 0%, #5a35c8 40%, #3b178f 76%, #1f0c4a 100%)", color: "#ffffff", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", fontSize: 44, fontWeight: 800 }}><span>Trusti</span><span style={{ color: "#2d1d63", marginLeft: -8 }}>Host</span></div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 76, fontWeight: 800, lineHeight: 1.05 }}>Hosting. Perfected.</div>
          <div style={{ fontSize: 34, marginTop: 24, color: "#2d1d63", lineHeight: 1.3 }}>Channel manager, cleaning, maintenance and guest messaging for UK short-let hosts.</div>
        </div>
        <div style={{ display: "flex", gap: 18, fontSize: 26, color: "#2d1d63" }}>
          <span>Airbnb</span><span>·</span><span>Booking.com</span><span>·</span><span>Vrbo</span><span>·</span><span>{`From ${gbp(Math.min(...PLANS.map((p) => p.pence))).replace(".00", "")} per listing`}</span>
        </div>
      </div>
    ),
    size,
  );
}
