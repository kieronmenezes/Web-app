import { notFound } from "next/navigation";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** A printable A4/Letter sign with the property's QR code, for the fridge or the welcome book. */
export default async function Sign({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await db();
  const [p] = await s<{ name: string }[]>`select name from properties where slug = ${slug}`;
  if (!p) notFound();
  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: "40px 24px", textAlign: "center", display: "flex", flexDirection: "column", gap: 18, alignItems: "center" }}>
      <p className="label">TrustiHost · {p.name}</p>
      <h1 style={{ fontSize: "2.4rem" }}>Something not working?</h1>
      <p style={{ fontSize: "1.15rem", maxWidth: 460 }}>Scan this code with your phone camera to report it. Our assistant can often help straight away, and our maintenance team is on hand if not.</p>
      <img src={`/api/qr/${slug}`} alt="QR code to report a maintenance issue" width={340} height={340} style={{ background: "#fff", padding: 8, borderRadius: 12 }} />
      <p className="muted">Works in any language. No app or sign-up needed.</p>
      <p style={{ fontWeight: 600 }}>Gas, smoke or fire? Leave the property and call emergency services first.</p>
      <button className="btn noprint" id="print">Print this sign</button>
      <script dangerouslySetInnerHTML={{ __html: `document.getElementById("print").onclick=function(){window.print()}` }} />
    </main>
  );
}
