import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { liveSite } from "@/lib/site-public";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Privacy policy" };

export default async function Privacy({ params }: { params: Promise<{ handle: string }> }) {
  const site = await liveSite((await params).handle);
  if (!site) notFound();
  const s = site.settings;
  return (<main className="st-wrap st-legal">
    <h1>Privacy policy</h1>
    {s.privacy ? s.privacy.split(/\n{2,}/).map((p, i) => <p key={i} className="st-pre">{p}</p>) : <>
      <p>{s.name} (&quot;we&quot;) runs this website to take bookings for our homes. This policy explains what we collect and why.</p>
      <h2>What we collect</h2>
      <p>When you book or send an inquiry, we collect your name, email address, phone number, the dates and number of guests, and any message you send. We use these only to manage your stay: to confirm your booking, take payment, send arrival details and contact you about your stay.</p>
      <h2>Who we share it with</h2>
      <p>Your details are seen by our team and the people who look after the home (for example cleaners, only where needed). Bookings are managed with TrustiHost, which stores them for us securely. We don&apos;t sell your details or use them for marketing without asking you.</p>
      <h2>How long we keep it</h2>
      <p>We keep booking records for as long as we need them for the stay and for our accounts and legal duties.</p>
      <h2>Your rights</h2>
      <p>You can ask to see, correct or delete the details we hold about you{s.email ? <> by emailing <a href={`mailto:${s.email}`}>{s.email}</a></> : " by contacting us"}.</p>
    </>}
  </main>);
}
