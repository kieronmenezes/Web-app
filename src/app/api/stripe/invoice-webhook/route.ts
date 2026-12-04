import { stripe } from "@/lib/billing";
import { confirmCardPayment } from "@/lib/invoice-card";

export const dynamic = "force-dynamic";

/**
 * Optional: Stripe tells us the moment a host's card payment for a cleaner invoice goes through, even if the host
 * closed the page. Set up in Stripe as a Connect webhook ("Events on connected accounts") for checkout.session.completed
 * and checkout.session.async_payment_succeeded, with its signing secret in STRIPE_INVOICE_WEBHOOK_SECRET.
 * Without it, payments are still picked up when the host comes back from Stripe or opens their invoices.
 */
export async function POST(req: Request) {
  const secret = process.env.STRIPE_INVOICE_WEBHOOK_SECRET;
  if (!secret) return new Response("not configured", { status: 503 });
  const body = await req.text();
  let event;
  try { event = stripe().webhooks.constructEvent(body, req.headers.get("stripe-signature") ?? "", secret); }
  catch { return new Response("bad signature", { status: 400 }); }
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const id = (event.data.object as { metadata?: Record<string, string> | null }).metadata?.invoice_id;
    // We don't trust the event's contents: confirmCardPayment asks Stripe again before marking anything paid.
    if (id && /^[0-9a-f-]{36}$/i.test(id)) await confirmCardPayment(id).catch((e) => console.error("invoice webhook", e));
  }
  return new Response("ok");
}
