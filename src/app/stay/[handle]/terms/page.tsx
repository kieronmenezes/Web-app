import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { liveSite } from "@/lib/site-public";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Terms and conditions" };

export default async function Terms({ params }: { params: Promise<{ handle: string }> }) {
  const site = await liveSite((await params).handle);
  if (!site) notFound();
  const s = site.settings;
  return (<main className="st-wrap st-legal">
    <h1>Terms and conditions</h1>
    {s.terms ? s.terms.split(/\n{2,}/).map((p, i) => <p key={i} className="st-pre">{p}</p>) : <>
      <p>These terms apply to stays booked directly with {s.name} on this website.</p>
      <h2>Your booking</h2>
      <p>A booking is confirmed when we confirm it on your booking page. If a home needs us to approve requests, nothing is booked until we accept. Prices shown include the fees listed when you book.</p>
      <h2>Payment</h2>
      <p>Your booking page shows how and when to pay, including any deposit. If payment isn&apos;t made by the date shown, we may cancel the booking.</p>
      <h2>Cancellations</h2>
      <p>Each home&apos;s cancellation policy is shown on its page and applies to your booking.</p>
      <h2>Your stay</h2>
      <p>Please follow the house rules shown on the home&apos;s page and keep to the number of guests you booked for. A refundable damage deposit may be taken where shown, and returned after your stay if nothing is damaged.</p>
      <h2>Contact</h2>
      <p>Questions? Contact us{s.phone ? ` on ${s.phone}` : ""}{s.email ? ` or at ${s.email}` : ""}.</p>
    </>}
  </main>);
}
