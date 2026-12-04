import Link from "next/link";
import { notFound } from "next/navigation";
import Header from "@/components/Header";
import { buildingBySlug } from "@/lib/buildings";

export const dynamic = "force-dynamic";

/** Where a building's QR code lands: the guest taps the room they're staying in, then reports the problem there. */
export default async function BuildingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const b = await buildingBySlug(slug);
  if (!b) notFound();
  return (<>
    <Header />
    <main className="wrap">
      <div className="col ios find-page">
        <div className="hero-band">
          <span className="label">{b.name}</span>
          <h1>Which room are you in?</h1>
          <p>Tap your room, then tell us what&apos;s wrong. We&apos;ll help you fix it, or send someone who can.</p>
        </div>
        <section className="panel">
          {b.rooms.length === 0 ? <p className="muted">No rooms are taking reports here at the moment. Please contact your host.</p>
            : <div className="room-grid">{b.rooms.map((r) => <Link key={r.slug} href={`/p/${r.slug}`} className="room-btn">{r.label}</Link>)}</div>}
        </section>
        <p className="muted small" style={{ textAlign: "center" }}>Gas, smoke or fire? Leave the building and call emergency services first.</p>
      </div>
    </main>
  </>);
}
