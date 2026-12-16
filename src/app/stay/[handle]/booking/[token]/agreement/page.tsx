import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requestByToken } from "@/lib/booking-site";
import { liveSite } from "@/lib/site-public";
import PrintButton from "../../../../PrintButton";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Rental agreement", robots: { index: false } };

/** The rental agreement exactly as the guest signed it, with their signature and when they signed. */
export default async function AgreementPage({ params }: { params: Promise<{ handle: string; token: string }> }) {
  const { handle, token } = await params;
  const site = await liveSite(handle);
  const r = await requestByToken(token);
  if (!site || !r || r.account_id !== site.account_id || !r.signed_at || !r.agreement) notFound();
  return (<main className="st-doc">
    <p className="st-noprint" style={{ display: "flex", gap: 12, alignItems: "center" }}><Link href={`/stay/${site.handle}/booking/${r.token}`}>‹ Back to your booking</Link><PrintButton /></p>
    <pre>{r.agreement}</pre>
    <hr />
    <p><b>Signed by the Guest</b></p>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {r.signature && <img className="st-sigimg" src={r.signature} alt={`Signature of ${r.signed_name ?? r.name}`} />}
    <p>{r.signed_name}<br /><span className="st-small st-muted">Signed electronically on {new Date(r.signed_at).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/London" })} (UK time) · booking {r.ref}</span></p>
  </main>);
}
