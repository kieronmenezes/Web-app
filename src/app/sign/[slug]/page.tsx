import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** A printable A4/Letter sign with the property's QR code, for the fridge or the welcome book. */
export default async function Sign({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await db();
  const [p] = await s<{ name: string; code: string | null }[]>`select name, code from properties where slug = ${slug}`;
  if (!p) notFound();
  const h = await headers();
  const host = (h.get("x-forwarded-host") || h.get("host") || "").split(",")[0].trim().replace(/^www\./, "");
  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: "40px 24px", textAlign: "center", display: "flex", flexDirection: "column", gap: 18, alignItems: "center" }}>
      <div style={{ background: "linear-gradient(125deg, #7a4dd8 0%, #5a35c8 40%, #3b178f 76%, #1f0c4a 100%)", border: "1px solid rgb(106 63 210 / .5)", borderRadius: 22, padding: "26px 30px", width: "100%", display: "flex", flexDirection: "column", alignItems: "center", gap: 10, printColorAdjust: "exact", WebkitPrintColorAdjust: "exact" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-onbrand.png" alt="TrustiHost" style={{ width: "min(420px, 90%)", height: "auto" }} />
        <p style={{ color: "#2d1d63", fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase", fontSize: ".86rem" }}>{p.name}</p>
      </div>
      <h1 style={{ fontSize: "2.4rem" }}>Something not working?</h1>
      <p style={{ fontSize: "1.15rem", maxWidth: 460 }}>Scan this code with your phone camera to report it. Our assistant can often help straight away, and our maintenance team is on hand if not.</p>
      <img src={`/api/qr/${slug}`} alt="QR code to report a maintenance issue" width={340} height={340} style={{ background: "#fff", padding: 8, borderRadius: 12 }} />
      {p.code && (
        <div style={{ border: "2px dashed #6a3fd2", borderRadius: 16, padding: "14px 22px", display: "flex", flexDirection: "column", gap: 6, alignItems: "center" }}>
          <p style={{ fontWeight: 600 }}>No camera? Go to <b>{host}/report</b> and enter this stay code:</p>
          <p style={{ fontSize: "2.6rem", fontWeight: 800, letterSpacing: ".3em", fontFamily: "ui-monospace, monospace", color: "#140f26", paddingLeft: ".3em" }}>{p.code}</p>
        </div>
      )}
      <p className="muted">Works in any language. No app or sign-up needed.</p>
      <p style={{ fontWeight: 600 }}>Gas, smoke or fire? Leave the property and call emergency services first.</p>
      <button className="btn noprint" id="print">Print this sign</button>
      <script dangerouslySetInnerHTML={{ __html: `document.getElementById("print").onclick=function(){window.print()}` }} />
    </main>
  );
}
