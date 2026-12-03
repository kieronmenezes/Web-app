import type { Metadata } from "next";
import { notFound } from "next/navigation";
import InvoicePaper from "@/components/InvoicePaper";
import { sharedInvoice } from "@/lib/invoices";
import PrintButton from "./PrintButton";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Invoice", robots: { index: false, follow: false } };

/** The share link: anyone with it can view and print (or save as PDF) a sent invoice. */
export default async function SharedInvoice({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ k?: string }> }) {
  const { id } = await params;
  const { k } = await searchParams;
  const inv = await sharedInvoice(id, k ?? "");
  if (!inv) notFound();
  return (
    <main className="inv-share">
      <div className="inv-bar noprint"><span className="muted small">Invoice {inv.number} from {inv.sender?.business}</span><PrintButton /></div>
      <InvoicePaper inv={inv} />
      <p className="muted small noprint" style={{ textAlign: "center" }}>Sent with TrustiHost</p>
    </main>
  );
}
